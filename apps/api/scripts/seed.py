from harness_app.config import Settings
from harness_app.database import Database, seed_admin


def main() -> None:
    settings = Settings()
    database = Database(settings.database_url)
    database.create_schema()
    admin = seed_admin(
        database,
        username=settings.demo_admin_username,
        password=settings.demo_admin_password,
    )
    database.engine.dispose()
    print(f"Seeded demo administrator: {admin.username}")


if __name__ == "__main__":
    main()
