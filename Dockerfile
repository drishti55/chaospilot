FROM node:22-bookworm-slim AS frontend
WORKDIR /src
COPY package*.json ./
RUN npm ci
COPY index.html main.tsx Workspace.tsx style.css vite.config.mjs tsconfig.json ./
RUN npm run build

FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd -m pilot && chown pilot /app
COPY api.py engine.py lab.py connected.py parcel.py bridge.py investigation.py ./
COPY CONNECTOR.md ./
COPY connector ./connector
COPY --from=frontend /src/dist dist
USER pilot
ENV PORT=8090 PYTHONUNBUFFERED=1
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import os,urllib.request; urllib.request.urlopen('http://localhost:'+os.environ['PORT']+'/health')"
CMD ["sh","-c","exec uvicorn api:app --host 0.0.0.0 --port $PORT --workers 1"]
