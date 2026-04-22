import os
from sqlalchemy import create_engine, Column, Integer, String, Float, ForeignKey, DateTime
from sqlalchemy.orm import declarative_base, sessionmaker, relationship
from passlib.context import CryptContext
from datetime import datetime

DATABASE_URL = "sqlite:///./morphology.db"
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    username = Column(String, unique=True, index=True)
    hashed_password = Column(String)
    role = Column(String, default="user") # 'admin' or 'user'

class Patient(Base):
    __tablename__ = "patients"
    id = Column(Integer, primary_key=True, index=True)
    patient_identifier = Column(String, unique=True, index=True) # E.g., 'PT-001'
    name = Column(String)
    created_at = Column(DateTime, default=datetime.utcnow)
    samples = relationship("Sample", back_populates="patient")

class Sample(Base):
    __tablename__ = "samples"
    id = Column(Integer, primary_key=True, index=True)
    patient_id = Column(Integer, ForeignKey("patients.id"))
    created_at = Column(DateTime, default=datetime.utcnow)
    patient = relationship("Patient", back_populates="samples")
    predictions = relationship("Prediction", back_populates="sample")

class Prediction(Base):
    __tablename__ = "predictions"
    id = Column(Integer, primary_key=True, index=True)
    sample_id = Column(Integer, ForeignKey("samples.id"))
    filename = Column(String)
    prediction_class = Column(String)
    confidence = Column(Float)
    abnormal_prob = Column(Float)
    non_sperm_prob = Column(Float)
    normal_prob = Column(Float)
    original_image_path = Column(String) # Will store the URL/Path to the saved image
    heatmap_image_path = Column(String)  # Will store the URL/Path to the saved heatmap
    sample = relationship("Sample", back_populates="predictions")

def init_db():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    # create default admin
    if not db.query(User).filter(User.username == "admin").first():
        hashed_pw = pwd_context.hash("admin")
        admin = User(username="admin", hashed_password=hashed_pw, role="admin")
        db.add(admin)
        db.commit()
    # create default doctor/user
    if not db.query(User).filter(User.username == "doctor").first():
        hashed_pw = pwd_context.hash("doctor123")
        doctor = User(username="doctor", hashed_password=hashed_pw, role="user")
        db.add(doctor)
        db.commit()
    db.close()
