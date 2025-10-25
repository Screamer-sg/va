from __future__ import annotations

import json
from pathlib import Path
from typing import List

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from .models import (
    ConfigurationRequest,
    ConfigurationResponse,
    ConversionRequest,
    ConversionResponse,
    DiffRequest,
    DiffResponse,
    HealthReport,
    PortTemplate,
    Profile,
)
from .services import (
    ConfigurationError,
    TemplateRegistry,
    convert_configuration,
    diff_configurations,
    generate_configuration,
    health_check,
)

app = FastAPI(title="Raisecom Configurator v6.2")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_registry() -> TemplateRegistry:
    return TemplateRegistry()


@app.get("/models", response_model=List[str])
def list_models(registry: TemplateRegistry = Depends(get_registry)) -> List[str]:
    return registry.models


@app.get("/templates/{model}", response_model=PortTemplate)
def get_template(model: str, registry: TemplateRegistry = Depends(get_registry)) -> PortTemplate:
    template = registry.get(model)
    ports = []
    for index in template.port_range:
        port_name = f"{template.port_prefix}/{index}"
        ports.append({"name": port_name, "mode": "disabled"})
    return PortTemplate.parse_obj({"ports": ports})


@app.post("/config/generate", response_model=ConfigurationResponse)
def post_generate_configuration(
    payload: ConfigurationRequest,
    registry: TemplateRegistry = Depends(get_registry),
) -> ConfigurationResponse:
    try:
        return generate_configuration(payload, registry)
    except ConfigurationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/config/preview", response_model=ConfigurationResponse)
def post_preview_configuration(
    payload: ConfigurationRequest,
    registry: TemplateRegistry = Depends(get_registry),
) -> ConfigurationResponse:
    return post_generate_configuration(payload, registry)


@app.post("/config/convert", response_model=ConversionResponse)
def post_convert_configuration(
    payload: ConversionRequest,
    registry: TemplateRegistry = Depends(get_registry),
) -> ConversionResponse:
    try:
        return convert_configuration(payload, registry)
    except ConfigurationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/config/health", response_model=HealthReport)
def post_health_check(payload: ConfigurationRequest) -> HealthReport:
    return health_check(payload)


@app.post("/config/diff", response_model=DiffResponse)
def post_diff(payload: DiffRequest) -> DiffResponse:
    return diff_configurations(payload)


@app.post("/profiles/export")
def export_profile(profile: Profile) -> FileResponse:
    profile_dir = Path("/tmp/raisecom_profiles")
    profile_dir.mkdir(parents=True, exist_ok=True)
    profile_path = profile_dir / f"{profile.metadata.name}.json"
    with profile_path.open("w", encoding="utf-8") as handle:
        json.dump(profile.dict(), handle, indent=2)
    return FileResponse(
        path=profile_path,
        media_type="application/json",
        filename=profile_path.name,
    )
