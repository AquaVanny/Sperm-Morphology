const dropArea = document.getElementById('drop-area');
const fileInput = document.getElementById('file-input');
const imagePreview = document.getElementById('image-preview');
const uploadContent = document.querySelector('.upload-content');
const analyzeBtn = document.getElementById('analyze-btn');
const loadingState = document.getElementById('loading');
const resultsContainer = document.getElementById('results');

let currentFile = null;

// Drag and drop event listeners
['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
    dropArea.addEventListener(eventName, preventDefaults, false);
});

function preventDefaults(e) { 
    e.preventDefault(); 
    e.stopPropagation(); 
}

['dragenter', 'dragover'].forEach(eventName => {
    dropArea.addEventListener(eventName, () => dropArea.classList.add('highlight'), false);
});

['dragleave', 'drop'].forEach(eventName => {
    dropArea.addEventListener(eventName, () => dropArea.classList.remove('highlight'), false);
});

dropArea.addEventListener('drop', (e) => {
    let dt = e.dataTransfer;
    let files = dt.files;
    handleFiles(files);
});

fileInput.addEventListener('change', function() { 
    handleFiles(this.files); 
});

// Click upload box to open dialog (unless clicking preview)
dropArea.addEventListener('click', (e) => {
    if (e.target !== fileInput && e.target !== imagePreview) {
        fileInput.click();
    }
});

function handleFiles(files) {
    if (files.length > 0) {
        currentFile = files[0];
        showPreview(currentFile);
        analyzeBtn.disabled = false;
        resultsContainer.classList.add('hidden');
    }
}

function showPreview(file) {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onloadend = function() {
        imagePreview.src = reader.result;
        imagePreview.style.display = 'block';
        uploadContent.style.display = 'none';
        
        // Apply smooth transition
        dropArea.style.padding = '1.5rem';
        dropArea.style.borderStyle = 'solid';
        dropArea.style.borderColor = 'rgba(255,255,255,0.1)';
    }
}

// Predict functionality
analyzeBtn.addEventListener('click', async () => {
    if (!currentFile) return;

    // UI Reset
    resultsContainer.classList.add('hidden');
    loadingState.classList.remove('hidden');
    analyzeBtn.disabled = true;

    // Reset confidence bar visually before next render
    document.getElementById('main-confidence-fill').style.width = '0%';

    const formData = new FormData();
    formData.append('file', currentFile);

    try {
        const response = await fetch('/predict', {
            method: 'POST',
            body: formData
        });

        if (!response.ok) throw new Error('Prediction API failed');

        const data = await response.json();
        displayResults(data);

    } catch (error) {
        console.error(error);
        alert('An error occurred during morphology analysis.');
    } finally {
        loadingState.classList.add('hidden');
        analyzeBtn.disabled = false;
    }
});

function displayResults(data) {
    resultsContainer.classList.remove('hidden');
    
    const preElement = document.getElementById('main-prediction');
    const fillElement = document.getElementById('main-confidence-fill');
    const textElement = document.getElementById('main-confidence-text');
    const listElement = document.getElementById('prob-list');

    // Update main text
    preElement.textContent = data.prediction;
    
    // Determine status color based on prediction class
    let color = '#3fb950'; // Green: Normal
    let glow = 'rgba(63, 185, 80, 0.4)';
    
    if (data.prediction.toLowerCase().includes('abnormal') || data.prediction.toLowerCase().includes('non')) {
        color = '#f85149'; // Red/Orange: Abnormal or Non-Sperm
        glow = 'rgba(248, 81, 73, 0.4)';
    }

    // Apply specific color styling
    preElement.style.color = color;
    preElement.style.textShadow = `0 0 20px ${glow}`;
    
    fillElement.style.backgroundColor = color;
    fillElement.style.boxShadow = `0 0 10px ${glow}`;
    
    // Animate the fill element width
    setTimeout(() => { 
        fillElement.style.width = data.confidence; 
    }, 100);
    
    textElement.textContent = data.confidence;

    // Build the probabilistic list Breakdown
    listElement.innerHTML = '';
    
    for (const [cls, prob] of Object.entries(data.probabilities)) {
        const li = document.createElement('li');
        li.className = 'prob-item';
        
        const clsSpan = document.createElement('span');
        clsSpan.textContent = cls.replace("_", " ");
        
        const probSpan = document.createElement('span');
        probSpan.textContent = prob.toFixed(2) + '%';

        li.appendChild(clsSpan);
        li.appendChild(probSpan);
        listElement.appendChild(li);
    }
}
