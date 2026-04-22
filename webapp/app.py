import os
import io
import base64
import uuid
import numpy as np
from datetime import datetime, timedelta

import torch
import torch.nn as nn
from torchvision import models, transforms
from PIL import Image

from fastapi import FastAPI, File, UploadFile, Depends, HTTPException, status, Form
from fastapi.staticfiles import StaticFiles
from fastapi.responses import HTMLResponse
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from typing import List
from jose import JWTError, jwt
import uvicorn

from database import init_db, SessionLocal, User, Patient, Sample, Prediction, pwd_context
from sqlalchemy.orm import Session

try:
    from pytorch_grad_cam import GradCAM
    from pytorch_grad_cam.utils.model_targets import ClassifierOutputTarget
    from pytorch_grad_cam.utils.image import show_cam_on_image
    HAS_GRADCAM = True
except ImportError:
    HAS_GRADCAM = False

app = FastAPI()

# Database & Auth
SECRET_KEY = "morphology_super_secret"
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 120

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="token")

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def create_access_token(data: dict):
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

def get_current_user(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)):
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
    )
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username: str = payload.get("sub")
        if username is None: raise credentials_exception
    except JWTError:
        raise credentials_exception
    user = db.query(User).filter(User.username == username).first()
    if user is None: raise credentials_exception
    return user

@app.on_event("startup")
def on_startup():
    init_db()

# Model Architecture setup
device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
num_classes = 3
class_names = ['Abnormal_Sperm', 'Non-Sperm', 'Normal_Sperm']

model = models.resnet50(weights=None)
num_ftrs = model.fc.in_features
model.fc = nn.Linear(num_ftrs, num_classes)

model_path = os.path.join(r"c:\Users\aquav\Downloads\archive (1)", 'best_sperm_morphology_model.pth')
try:
    model.load_state_dict(torch.load(model_path, map_location=device))
except Exception as e:
    print(f"Error loading model: {e}")

model = model.to(device)
model.eval()

cam = None
if HAS_GRADCAM:
    target_layers = [model.layer4[-1]]
    cam = GradCAM(model=model, target_layers=target_layers)

transform = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])
])

app.mount("/static", StaticFiles(directory="static"), name="static")

@app.get("/", response_class=HTMLResponse)
async def read_index():
    with open("static/index.html", "r", encoding="utf-8") as f:
        return f.read()

from pydantic import BaseModel

class UserCreate(BaseModel):
    username: str
    password: str
    role: str = "user"

@app.post("/token")
async def login(form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == form_data.username).first()
    if not user or not pwd_context.verify(form_data.password, user.hashed_password):
        raise HTTPException(status_code=400, detail="Incorrect username or password")
    
    access_token = create_access_token(data={"sub": user.username, "role": user.role})
    return {"access_token": access_token, "role": user.role, "username": user.username}

@app.post("/users")
def create_system_user(new_user: UserCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Operation permitted for Administrators only.")
        
    existing_user = db.query(User).filter(User.username == new_user.username).first()
    if existing_user:
        raise HTTPException(status_code=400, detail="Username already exists.")
        
    hashed_pw = pwd_context.hash(new_user.password)
    db_user = User(username=new_user.username, hashed_password=hashed_pw, role=new_user.role.lower())
    db.add(db_user)
    db.commit()
    
    return {"message": "User created successfully", "username": new_user.username}

@app.get("/patients")
def get_patients(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    patients = db.query(Patient).all()
    results = []
    for p in patients:
        results.append({
            "id": p.id,
            "identifier": p.patient_identifier,
            "name": p.name,
            "created_at": p.created_at.isoformat(),
            "sample_count": len(p.samples)
        })
    return results

@app.get("/analyses")
def get_analyses(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    samples = db.query(Sample).order_by(Sample.created_at.desc()).all()
    res = []
    for s in samples:
        preds = db.query(Prediction).filter(Prediction.sample_id == s.id).all()
        res.append({
            "sample_id": s.id,
            "patient_identifier": s.patient.patient_identifier if s.patient else "Unknown",
            "created_at": s.created_at.isoformat(),
            "total_images": len(preds),
            "predictions": [{
                "filename": p.filename,
                "prediction": p.prediction_class,
                "confidence": p.confidence,
                "original_img": p.original_image_path,
                "heatmap_img": p.heatmap_image_path
            } for p in preds]
        })
    return res

@app.get("/patients/{identifier}/analyses")
def get_patient_analyses(identifier: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    patient = db.query(Patient).filter(Patient.patient_identifier == identifier).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
        
    samples = db.query(Sample).filter(Sample.patient_id == patient.id).order_by(Sample.created_at.desc()).all()
    res = []
    for s in samples:
        preds = db.query(Prediction).filter(Prediction.sample_id == s.id).all()
        res.append({
            "sample_id": s.id,
            "created_at": s.created_at.isoformat(),
            "total_images": len(preds),
            "predictions": [{
                "filename": p.filename,
                "prediction": p.prediction_class,
                "confidence": p.confidence,
                "original_img": p.original_image_path,
                "heatmap_img": p.heatmap_image_path
            } for p in preds]
        })
    return res

@app.post("/predict")
async def predict(
    files: List[UploadFile] = File(...),
    patient_identifier: str = Form(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    # Patient handling
    pat = db.query(Patient).filter(Patient.patient_identifier == patient_identifier).first()
    if not pat:
        pat = Patient(name="Unknown", patient_identifier=patient_identifier)
        db.add(pat)
        db.commit()
        db.refresh(pat)
        
    sample = Sample(patient_id=pat.id)
    db.add(sample)
    db.commit()
    db.refresh(sample)
    
    os.makedirs("static/saved_scans", exist_ok=True)
    results = []
    images_to_process = []
    
    import zipfile
    for file in files:
        contents = await file.read()
        if file.filename.lower().endswith('.zip'):
            try:
                with zipfile.ZipFile(io.BytesIO(contents)) as z:
                    for zinfo in z.infolist():
                        if not zinfo.is_dir() and zinfo.filename.lower().endswith(('.png', '.jpg', '.jpeg', '.bmp')):
                            img_bytes = z.read(zinfo)
                            images_to_process.append((zinfo.filename, img_bytes))
            except Exception as e:
                print(f"Error reading zip: {e}")
        else:
            images_to_process.append((file.filename, contents))
    
    for filename, contents in images_to_process:
        try:
            image = Image.open(io.BytesIO(contents)).convert('RGB')
        except Exception:
            continue
            
        input_tensor = transform(image).unsqueeze(0).to(device)
        
        with torch.no_grad():
            outputs = model(input_tensor)
            probabilities = torch.nn.functional.softmax(outputs[0], dim=0)
            confidence, predicted_idx = torch.max(probabilities, 0)
            
        prediction = class_names[predicted_idx.item()]
        conf_value = float(confidence.item()) * 100
        abn_prob = float(probabilities[0].item()) * 100
        non_prob = float(probabilities[1].item()) * 100
        norm_prob = float(probabilities[2].item()) * 100
        all_probs = {class_names[i]: float(probabilities[i].item()) * 100 for i in range(num_classes)}
        
        uid = f"{pat.patient_identifier}_{sample.id}_{uuid.uuid4().hex[:6]}"
        orig_path = f"static/saved_scans/{uid}_orig.jpg"
        
        orig_buffered = io.BytesIO()
        image_resize = image.copy().resize((224, 224))
        image_resize.save(orig_buffered, format="JPEG")
        image_resize.save(orig_path, format="JPEG")
        orig_base64 = base64.b64encode(orig_buffered.getvalue()).decode("utf-8")
        
        cam_base64 = None
        heat_path = None
        if cam is not None:
            targets = [ClassifierOutputTarget(predicted_idx.item())]
            grayscale_cam = cam(input_tensor=input_tensor, targets=targets)[0, :]
            
            img_float = np.float32(image.resize((224, 224))) / 255.0
            cam_image = show_cam_on_image(img_float, grayscale_cam, use_rgb=True)
            
            cam_image_pil = Image.fromarray(cam_image)
            buffered = io.BytesIO()
            cam_image_pil.save(buffered, format="JPEG")
            cam_base64 = base64.b64encode(buffered.getvalue()).decode("utf-8")
            
            heat_path = f"static/saved_scans/{uid}_heat.jpg"
            cam_image_pil.save(heat_path, format="JPEG")
            
        pred_record = Prediction(
            sample_id=sample.id,
            filename=filename, # Use the dynamic filename (accounts for zip entries)
            prediction_class=prediction.replace("_", " "),
            confidence=conf_value,
            abnormal_prob=abn_prob,
            non_sperm_prob=non_prob,
            normal_prob=norm_prob,
            original_image_path="/" + orig_path,
            heatmap_image_path="/" + heat_path if heat_path else None
        )
        db.add(pred_record)
        
        results.append({
            "filename": filename,
            "prediction": prediction.replace("_", " "),
            "confidence": f"{conf_value:.2f}%",
            "probabilities": all_probs,
            "heatmap_base64": cam_base64,
            "original_base64": orig_base64
        })
        
    db.commit()
    return {"results": results, "sample_id": sample.id}

if __name__ == "__main__":
    uvicorn.run("app:app", host="127.0.0.1", port=8000, reload=True)
