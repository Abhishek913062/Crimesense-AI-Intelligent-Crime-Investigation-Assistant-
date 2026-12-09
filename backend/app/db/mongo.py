"""MongoDB connection (users, cases, evidence, statements)."""
import logging

from pymongo import ASCENDING, DESCENDING, AsyncMongoClient

from app.config import settings

log = logging.getLogger(__name__)

# One shared client for the whole app. Short timeout so /health answers fast.
# tz_aware=True returns dates with their UTC timezone attached.
client = AsyncMongoClient(settings.mongo_uri, serverSelectionTimeoutMS=3000, tz_aware=True)
db = client[settings.mongo_db_name]

# Collections
users = db["users"]
cases = db["cases"]
evidence = db["evidence"]
statements = db["statements"]
analyses = db["analyses"]  # saved AI results per case (contradictions, intelligence, report...)
counters = db["counters"]  # for auto-numbering (e.g. case numbers, FACE_001)

# Investigation intelligence (v2)
detections = db["detections"]        # things the AI found in evidence (FACE_001, VEHICLE_002...), waiting for review
entities = db["entities"]            # verified people / vehicles / objects / places of a case (source of truth)
relationships = db["relationships"]  # arrows between entities (copied to Neo4j for graph queries)
events = db["events"]                # timeline events: who did what, where, when, with which evidence
leads = db["leads"]                  # open investigation tasks
audit_log = db["audit_log"]          # append-only history of every change (never deleted)


async def ping() -> None:
    """Raises an error if MongoDB is unreachable."""
    await client.admin.command("ping")


async def ensure_indexes() -> None:
    """Create indexes on startup. Logs a warning instead of crashing if Mongo is down."""
    try:
        await users.create_index([("email", ASCENDING)], unique=True)
        await cases.create_index([("created_at", DESCENDING)])
        await cases.create_index([("case_number", ASCENDING)], unique=True)
        await evidence.create_index([("case_id", ASCENDING), ("created_at", DESCENDING)])
        await statements.create_index([("case_id", ASCENDING), ("created_at", DESCENDING)])
        await analyses.create_index([("case_id", ASCENDING), ("kind", ASCENDING)], unique=True)
        await detections.create_index([("case_id", ASCENDING), ("status", ASCENDING)])
        await detections.create_index([("evidence_id", ASCENDING)])
        await detections.create_index([("entity_id", ASCENDING)])
        await entities.create_index([("case_id", ASCENDING), ("status", ASCENDING)])
        await relationships.create_index([("case_id", ASCENDING)])
        await events.create_index([("case_id", ASCENDING), ("occurred_at", ASCENDING)])
        await leads.create_index([("case_id", ASCENDING), ("status", ASCENDING)])
        await audit_log.create_index([("seq", ASCENDING)], unique=True)
        await audit_log.create_index([("case_id", ASCENDING), ("seq", DESCENDING)])
        await audit_log.create_index([("target.id", ASCENDING)])
    except Exception as e:
        log.warning("Could not create MongoDB indexes: %s", e)


async def next_sequence(name: str) -> int:
    """Atomically increase and return a counter (1, 2, 3...)."""
    doc = await counters.find_one_and_update(
        {"_id": name}, {"$inc": {"value": 1}}, upsert=True, return_document=True
    )
    return doc["value"]


async def close() -> None:
    await client.close()
