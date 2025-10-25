# Raisecom Configurator v6.2

This repository provides a web-based toolkit for building configuration files for Raisecom switches without connecting to the hardware. The solution is split into a FastAPI backend for configuration logic and a React + TailwindCSS frontend for the interactive designer UI.

## Features

* Generate CLI scripts and JSON configuration files for supported Raisecom models.
* Real-time preview of generated commands with smart validation warnings.
* Convert configurations between models while preserving logical intent.
* Export profiles to JSON and download CLI/CFG artifacts locally.
* Docker Compose setup for running the full stack locally.

## Getting Started

### Prerequisites

* Docker and Docker Compose

### Local Development

```bash
docker compose up --build
```

The backend will be available on <http://localhost:8000> and the frontend on <http://localhost:5173>.

### Running Backend Tests

Install dependencies and execute pytest:

```bash
pip install -r backend/requirements.txt
pytest tests/test_backend_services.py
```

## Project Structure

```
backend/      # FastAPI service
frontend/     # React + Tailwind interface
docker-compose.yml
```

## Environment Variables

* `VITE_API_BASE_URL` (frontend) – URL for the backend API (defaults to `http://localhost:8000`).

## License

This project is distributed under the MIT License.
