FROM python:3.12-alpine
RUN pip install --no-cache-dir aiohttp==3.14.5
WORKDIR /app
COPY server.py .
COPY public public
USER 65534
CMD ["python","-u","server.py"]
