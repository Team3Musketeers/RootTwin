# One image for the API (+ built 3D front-end), the line runner and the live detector. With `--target live` the same image plus
# Node.js for the night watch of the live plant (roottwin/live.py).
# Build context = repository root.
FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# the plant packs, read by the browser and by Python (frontend/src/ops/pack.ts imports ../../../config)
COPY config/ /config/
RUN npx vite build && npm run build:brain

FROM python:3.12-slim AS base
WORKDIR /app
# PYTHONPATH: import roottwin from /app (not site-packages) so docs/manuals and frontend/dist resolve
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=/app
COPY pyproject.toml ./
# shortcut: no torch in this image (PPO row of Play/benchmark skipped); install .[ml] + stable-baselines3 to add it
# versions tested together (shap < 0.50 breaks on numpy >= 2.3). Dependencies first: a code change keeps this layer.
RUN mkdir roottwin && touch roottwin/__init__.py && \
    pip install --no-cache-dir . numpy==2.2.4 scikit-learn==1.6.1 shap==0.54.1 gymnasium==1.4.0 ortools==9.15.6755 anthropic
COPY roottwin/ ./roottwin/
COPY config/ ./config/
COPY docs/manuals/ ./docs/manuals/
COPY scripts/run_line.py ./scripts/
COPY --from=web /web/dist ./frontend/dist
RUN useradd --create-home appuser

FROM base AS live
COPY --from=node:22-slim /usr/local/bin/node /usr/local/bin/node
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6 && rm -rf /var/lib/apt/lists/*
COPY --from=web /web/dist-brain ./frontend/dist-brain
RUN mkdir -p data/live && chown -R appuser data
USER appuser
EXPOSE 8040
CMD ["python", "-m", "roottwin.live", "--network"]

FROM base AS app
USER appuser
EXPOSE 8000
CMD ["uvicorn", "roottwin.api:app", "--host", "0.0.0.0", "--port", "8000"]
