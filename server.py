import asyncio
import hashlib
import re
import secrets
import sqlite3
import time
from pathlib import Path

from aiohttp import web, WSMsgType

db = sqlite3.connect('/data/channels.db', isolation_level=None)
db.execute('CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY, expires INTEGER, owner TEXT, invite TEXT, guest TEXT)')
db.execute('CREATE INDEX IF NOT EXISTS expiry ON rooms(expires)')
sessions = {}
routes = web.RouteTableDef()
origin = 'https://filetrans.ai.syspage.ru'


def digest(value):
    if not isinstance(value, str) or not re.fullmatch('[a-f0-9]{64}', value):
        raise ValueError
    return hashlib.sha256(value.encode()).hexdigest()


def authorize(info):
    token = digest(info['token'])
    invite = digest(info['invite'])
    now = int(time.time())
    if info.get('create'):
        if db.execute('SELECT count(*) FROM rooms').fetchone()[0] >= 20000:
            return 'busy'
        rid = secrets.token_hex(16)
        expires = now + 72 * 3600
        db.execute('INSERT INTO rooms VALUES(?,?,?,?,NULL)', (rid, expires, token, invite))
        return rid, expires, 0
    rid = info['id']
    if not re.fullmatch('[a-f0-9]{32}', rid):
        return 'invalid'
    row = db.execute('SELECT expires,owner,invite,guest FROM rooms WHERE id=?', (rid,)).fetchone()
    if not row or row[0] <= now:
        return 'expired'
    expires, owner, proof, guest = row
    if not secrets.compare_digest(invite, proof):
        return 'invalid'
    if secrets.compare_digest(owner, token):
        return rid, expires, 0
    if guest is None:
        db.execute('UPDATE rooms SET guest=? WHERE id=?', (token, rid))
    elif not secrets.compare_digest(guest, token):
        return 'locked'
    return rid, expires, 1


@routes.get('/socket')
async def socket(request):
    if request.headers.get('Origin') != origin or len(sessions) >= 300:
        raise web.HTTPForbidden()
    ws = web.WebSocketResponse(compress=False, heartbeat=30, max_msg_size=1050000)
    await ws.prepare(request)
    try:
        info = await ws.receive_json(timeout=8)
        result = authorize(info)
    except (ValueError, KeyError, TypeError, TimeoutError, AttributeError):
        result = 'invalid'
    if isinstance(result, str):
        await ws.send_json(dict(error=result))
        return ws
    rid, expires, role = result
    key, other = (rid, role), (rid, 1-role)
    if key in sessions:
        await ws.send_json(dict(error='duplicate'))
        return ws
    sessions[key] = ws
    try:
        await ws.send_json(dict(id=rid, expires=expires, role=role))
        if other in sessions:
            await ws.send_json(dict(online=True))
            await sessions[other].send_json(dict(online=True))
        async with asyncio.timeout(expires-time.time()):
            async for msg in ws:
                if msg.type == WSMsgType.TEXT and msg.data == 'ping':
                    await ws.send_json(dict(pong=True))
                    continue
                if msg.type != WSMsgType.BINARY or (role and len(msg.data) > 1024):
                    break
                peer = sessions.get(other)
                if peer:
                    await asyncio.wait_for(peer.send_bytes(msg.data), 60)
    except (ConnectionError, TimeoutError):
        pass
    finally:
        sessions.pop(key, None)
        if other in sessions:
            try:
                await sessions[other].send_json(dict(online=False))
            except ConnectionError:
                pass
    return ws


async def cleanup(app):
    async def sweep():
        while True:
            db.execute('DELETE FROM rooms WHERE expires<=?', (time.time(),))
            await asyncio.sleep(60)
    task = asyncio.create_task(sweep())
    yield
    task.cancel()


async def index(request):
    return web.FileResponse('public/index.html')


app = web.Application()
app.cleanup_ctx.append(cleanup)
app.add_routes(routes)
app.router.add_get('/', index)
app.router.add_get('/trans/{id:[0-9a-f]{32}}', index)
for path in Path('public').iterdir():
    app.router.add_get('/'+path.name, lambda request, p=path: web.FileResponse(p))
web.run_app(app, access_log=None)
