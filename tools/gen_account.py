#!/usr/bin/env python3
"""
Выдача тестового логина — урезанная копия Platform/gen_account.py для CI.

Зачем копия. Правило проекта: логины для регистрации берутся только из
gen_account.py, руками не придумываем. Оригинал живёт в Platform/ и в этот
репозиторий не входит — там же лежит accounts.md с паролями. На раннере
GitHub его нет, поэтому здесь повторён ровно формат логина, и больше ничего.

Чего здесь намеренно НЕТ:
  * журнала accounts.md — на раннере его некуда писать и незачем;
  * отметки депозитов, выбора валюты, буфера обмена, пачки аккаунтов.
Нужно это всё — бери оригинал в Platform/.

Формат логина (менялся 27.11.2026 вместе с доменом):
    qa.<бренд>.<страна>.<ддмм>[.<метка>].<4 знака>@test.starcrown.partners

Если формат в Platform/gen_account.py изменится — поправь и здесь, иначе
локальные и CI-прогоны начнут заводить игроков по-разному.

Пароль не печатаем и не зашиваем: он приходит из TEST_PASSWORD.
"""
import argparse
import os
import secrets
import string
import sys
from datetime import datetime

try:
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("Asia/Baku")
except Exception:
    TZ = None

DOMAIN = "test.starcrown.partners"


# Без аннотации `str | None`: на macOS системный python3 — 3.9, там этот синтаксис падает.
def make_login(brand, country, tag):
    stamp = datetime.now(TZ).strftime("%d%m") if TZ else datetime.now().strftime("%d%m")
    rand = "".join(secrets.choice(string.ascii_lowercase + string.digits) for _ in range(4))
    parts = ["qa", brand.lower(), country.lower(), stamp]
    if tag:
        parts.append("".join(ch for ch in tag.lower() if ch.isalnum()))
    parts.append(rand)
    return ".".join(p for p in parts if p) + "@" + DOMAIN


def main() -> int:
    p = argparse.ArgumentParser(description="Тестовый логин для CI-прогона.")
    p.add_argument("country", help="код страны, например DE")
    p.add_argument("--brand", required=True)
    p.add_argument("--tag", default="")
    # Принимаем и молча игнорируем: вызывающий код общий с локальным запуском,
    # где журнал есть. Здесь журнала нет вообще, так что флаг ничего не меняет.
    p.add_argument("--no-log", action="store_true", help=argparse.SUPPRESS)
    a = p.parse_args()

    if not os.environ.get("TEST_PASSWORD"):
        print("Не задана переменная TEST_PASSWORD — пароль тестовых учёток.", file=sys.stderr)
        return 2

    # Формат вывода повторяет оригинал: вызывающий код ищет строку «Логин: …».
    print(f"  Логин:  {make_login(a.brand, a.country, a.tag)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
