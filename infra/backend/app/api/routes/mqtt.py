from fastapi import APIRouter, Depends, Response
from dishka.integrations.fastapi import FromDishka, inject

from app.api.deps import get_current_user
from app.api.schemas import MqttCredentialsOut
from app.core.config import Settings
from app.domain.entities import User

router = APIRouter(prefix="/mqtt", tags=["mqtt"])


@router.get("/credentials", response_model=MqttCredentialsOut)
@inject
async def get_mqtt_credentials(
    response: Response,
    settings: FromDishka[Settings],
    current_user: User = Depends(get_current_user),
):
    response.headers["Cache-Control"] = "no-store"
    return MqttCredentialsOut(username=settings.mqtt_user, password=settings.mqtt_password)
