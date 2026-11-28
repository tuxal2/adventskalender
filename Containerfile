FROM docker.io/library/python:3.13-alpine

LABEL org.opencontainers.image.title="adventskalender" \
      org.opencontainers.image.description="Adventskalender zum Freirubbeln"

RUN apk add --no-cache tzdata

WORKDIR /app
COPY app/ /app/

ENV KALENDER_DATA=/data \
    KALENDER_PORT=8080 \
    PYTHONUNBUFFERED=1

RUN mkdir -p /data/images
USER 1000:1000
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s CMD python3 -c "import urllib.request,sys; urllib.request.urlopen('http://127.0.0.1:8080/healthz', timeout=2)" || exit 1

CMD ["python3", "/app/server.py"]
