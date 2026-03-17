import os
import io
import torch
import torch.nn as nn
from torchvision import models, transforms
from PIL import Image
from fastapi import FastAPI, File, UploadFile
from fastapi.staticfiles import StaticFiles
from fastapi.responses import HTMLResponse
import uvicorn

app = FastAPI()

# Setup device and model parameters
device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
num_classes = 3
class_names = ['Abnormal_Sperm', 'Non-Sperm', 'Normal_Sperm']

# Initialize Model Architecture
print(f"Loading ResNet50 model on {device}...")
model = models.resnet50(weights=None)
num_ftrs = model.fc.in_features
model.fc = nn.Linear(num_ftrs, num_classes)

# Load the trained weights
model_path = os.path.join(r"c:\Users\aquav\Downloads\archive (1)", 'best_sperm_morphology_model.pth')
try:
    model.load_state_dict(torch.load(model_path, map_location=device))
    print("Model loaded successfully!")
except Exception as e:
    print(f"Error loading model: {e}")

model = model.to(device)
model.eval()

# Transforms (must match training exactly)
transform = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])
])

# Mount static files for the frontend
app.mount("/static", StaticFiles(directory="static"), name="static")

@app.get("/", response_class=HTMLResponse)
async def read_index():
    with open("static/index.html", "r", encoding="utf-8") as f:
        return f.read()

@app.post("/predict")
async def predict(file: UploadFile = File(...)):
    contents = await file.read()
    image = Image.open(io.BytesIO(contents)).convert('RGB')
    
    # Preprocess the image
    input_tensor = transform(image).unsqueeze(0).to(device)
    
    # Run inference
    with torch.no_grad():
        outputs = model(input_tensor)
        probabilities = torch.nn.functional.softmax(outputs[0], dim=0)
        confidence, predicted_idx = torch.max(probabilities, 0)
        
    prediction = class_names[predicted_idx.item()]
    conf_value = float(confidence.item()) * 100
    
    # Get layout of all probabilities
    all_probs = {class_names[i]: float(probabilities[i].item()) * 100 for i in range(num_classes)}
    
    return {
        "prediction": prediction.replace("_", " "),
        "confidence": f"{conf_value:.2f}%",
        "probabilities": all_probs
    }

if __name__ == "__main__":
    uvicorn.run("app:app", host="127.0.0.1", port=8000, reload=True)
