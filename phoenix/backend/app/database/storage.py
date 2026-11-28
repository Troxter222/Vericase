"""SQLAlchemy persistence shared by local SQLite and PostgreSQL."""

import os
from datetime import UTC, datetime

from sqlalchemy import JSON, DateTime, Integer, String, create_engine, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker


class Base(DeclarativeBase):
    pass


class Record(Base):
    __tablename__ = "phoenix_records"

    kind: Mapped[str] = mapped_column(String(40), primary_key=True)
    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, primary_key=True)
    payload: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class Store:
    def __init__(self, url=None):
        self.engine = create_engine(
            url or os.getenv("PHOENIX_DATABASE_URL", "sqlite:///phoenix.sqlite3")
        )
        self.session = sessionmaker(self.engine)

    def initialize(self):
        Base.metadata.create_all(self.engine)

    def put(self, kind, key, payload, version=1):
        with self.session.begin() as session:
            session.merge(Record(kind=kind, key=key, version=version, payload=payload))
        return {"id": key, "version": version, **payload}

    def append(self, kind, key, payload):
        for attempt in range(5):
            try:
                with self.session.begin() as session:
                    latest = session.scalar(
                        select(Record.version)
                        .where(Record.kind == kind, Record.key == key)
                        .order_by(Record.version.desc())
                        .limit(1)
                    )
                    version = (latest or 0) + 1
                    session.add(
                        Record(kind=kind, key=key, version=version, payload=payload)
                    )
                return {"id": key, "version": version, **payload}
            except IntegrityError:
                if attempt == 4:
                    raise

    def get(self, kind, key, version=None):
        with self.session() as session:
            statement = select(Record).where(Record.kind == kind, Record.key == key)
            if version is not None:
                statement = statement.where(Record.version == version)
            row = session.scalar(statement.order_by(Record.version.desc()).limit(1))
            return self.serialize(row) if row else None

    def list(self, kind):
        with self.session() as session:
            rows = session.scalars(
                select(Record)
                .where(Record.kind == kind)
                .order_by(Record.created_at.desc(), Record.key, Record.version.desc())
            )
            return [self.serialize(row) for row in rows]

    @staticmethod
    def serialize(row):
        return {"id": row.key, "version": row.version, **row.payload}
