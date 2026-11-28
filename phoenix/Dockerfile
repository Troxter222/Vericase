FROM node:24-bookworm-slim AS web
WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
COPY branding/ /build/branding
RUN npm run build

FROM python:3.12-slim
WORKDIR /opt/phoenix
COPY backend/requirements.lock ./requirements.lock
RUN pip install --no-cache-dir -r requirements.lock
COPY backend/app ./app
COPY results ./results
COPY presentation ./presentation
COPY --from=web /build/frontend/dist ./frontend
ENV PHOENIX_RESULTS=/opt/phoenix/results \
    PHOENIX_PRESENTATION=/opt/phoenix/presentation \
    PHOENIX_FRONTEND=/opt/phoenix/frontend \
    PHOENIX_DATABASE_URL=sqlite:////state/phoenix.sqlite3 \
    PYTHONDONTWRITEBYTECODE=1
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
