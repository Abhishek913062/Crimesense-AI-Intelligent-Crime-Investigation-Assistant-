"""Neo4j connection (people, places, events and their relationships)."""
from neo4j import AsyncGraphDatabase

from app.config import settings

# The driver manages a pool of connections to the graph database.
driver = AsyncGraphDatabase.driver(
    settings.neo4j_uri,
    auth=(settings.neo4j_user, settings.neo4j_password),
    connection_timeout=3,
)


async def ping() -> None:
    """Raises an error if Neo4j is unreachable or the password is wrong."""
    await driver.verify_connectivity()


async def close() -> None:
    await driver.close()
