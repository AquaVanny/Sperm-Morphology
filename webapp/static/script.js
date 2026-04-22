// Core UI Elements
const dropArea = document.getElementById('drop-area');
const fileInput = document.getElementById('file-input');
const previewGrid = document.getElementById('preview-grid');
const uploadContent = document.querySelector('.upload-content');
const analyzeBtn = document.getElementById('analyze-btn');
const loadingState = document.getElementById('loading');
const resultsContainer = document.getElementById('results');
const exportBtn = document.getElementById('export-btn');

// Login Elements
const loginContainer = document.getElementById('login-container');
const dashboardContainer = document.getElementById('dashboard-container');
const loginBtn = document.getElementById('login-btn');
const logoutBtn = document.getElementById('logout-btn');
const loginError = document.getElementById('login-error');
const usernameInput = document.getElementById('username');
const passwordInput = document.getElementById('password');
const patientIdInput = document.getElementById('patient-id');

let currentFiles = [];
let batchResultsData = [];

// ======= AUTHENTICATION =======
function checkAuth() {
    const token = localStorage.getItem('access_token');
    const role = localStorage.getItem('role');
    if (token) {
        loginContainer.classList.add('hidden');
        dashboardContainer.classList.remove('hidden');
        loadPatients(); // preload
        
        if(role === 'admin') {
            document.getElementById('nav-admin').classList.remove('hidden');
        } else {
            document.getElementById('nav-admin').classList.add('hidden');
        }
    } else {
        loginContainer.classList.remove('hidden');
        dashboardContainer.classList.add('hidden');
    }
}
checkAuth();

loginBtn.addEventListener('click', async () => {
    const formData = new FormData();
    formData.append('username', usernameInput.value);
    formData.append('password', passwordInput.value);

    try {
        loginBtn.textContent = 'Authenticating...';
        const response = await fetch('/token', {
            method: 'POST',
            body: formData
        });
        
        if (!response.ok) throw new Error('Invalid login');
        
        const data = await response.json();
        localStorage.setItem('access_token', data.access_token);
        localStorage.setItem('role', data.role);
        loginError.classList.add('hidden');
        checkAuth();
    } catch(err) {
        loginError.classList.remove('hidden');
    } finally {
        loginBtn.innerHTML = 'Sign In To Portal';
    }
});

logoutBtn.addEventListener('click', () => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('role');
    checkAuth();
});

// ======= TAB NAVIGATION =======
const navLinks = document.querySelectorAll('.nav-links li');
const tabContents = document.querySelectorAll('.tab-content');

navLinks.forEach(link => {
    link.addEventListener('click', () => {
        navLinks.forEach(l => l.classList.remove('active'));
        tabContents.forEach(t => t.classList.add('hidden'));
        
        link.classList.add('active');
        const targetTab = document.getElementById(link.dataset.tab);
        targetTab.classList.remove('hidden');
        
        if(link.dataset.tab === 'patients-tab') loadPatients();
        if(link.dataset.tab === 'history-tab') loadAnalyses();
    });
});

document.getElementById('refresh-patients-btn')?.addEventListener('click', loadPatients);
document.getElementById('refresh-analyses-btn')?.addEventListener('click', loadAnalyses);

// ======= UPLOADS & DRAG/DROP =======
['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
    dropArea.addEventListener(eventName, preventDefaults, false);
});
function preventDefaults(e) { e.preventDefault(); e.stopPropagation(); }

['dragenter', 'dragover'].forEach(eventName => dropArea.addEventListener(eventName, () => dropArea.classList.add('highlight'), false));
['dragleave', 'drop'].forEach(eventName => dropArea.addEventListener(eventName, () => dropArea.classList.remove('highlight'), false));

dropArea.addEventListener('drop', (e) => handleFiles(e.dataTransfer.files));
fileInput.addEventListener('change', function() { handleFiles(this.files); });

dropArea.addEventListener('click', (e) => {
    if (e.target !== fileInput && !e.target.closest('.preview-grid') && !e.target.closest('.browse-link')) {
        fileInput.click();
    }
});

function handleFiles(files) {
    if (files.length > 0) {
        currentFiles = Array.from(files);
        showPreviews(currentFiles);
        analyzeBtn.disabled = false;
        resultsContainer.classList.add('hidden');
    }
}

function showPreviews(files) {
    previewGrid.innerHTML = '';
    previewGrid.classList.remove('hidden');
    uploadContent.style.display = 'none';
    
    files.forEach(file => {
        if(file.name.endsWith('.zip')) {
            const icon = document.createElement('div');
            icon.className = 'preview-img';
            icon.style.background = '#e2e8f0';
            icon.style.display = 'flex';
            icon.style.alignItems = 'center';
            icon.style.justifyContent = 'center';
            icon.style.fontSize = '0.8rem';
            icon.style.textAlign = 'center';
            icon.textContent = 'ZIP Folder';
            previewGrid.appendChild(icon);
            return;
        }
        
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onloadend = function() {
            const img = document.createElement('img');
            img.src = reader.result;
            img.className = 'preview-img';
            previewGrid.appendChild(img);
        }
    });
}

// ======= ANALYSIS & PREDICTION =======
analyzeBtn.addEventListener('click', async () => {
    if (currentFiles.length === 0) return;

    if(!patientIdInput.value.trim()) {
        alert("Please enter a Patient ID reference for tracking.");
        return;
    }

    resultsContainer.classList.add('hidden');
    loadingState.classList.remove('hidden');
    analyzeBtn.disabled = true;

    const formData = new FormData();
    currentFiles.forEach(f => formData.append('files', f));
    formData.append('patient_identifier', patientIdInput.value.trim());

    try {
        const token = localStorage.getItem('access_token');
        const response = await fetch('/predict', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });

        if (response.status === 401) { logoutBtn.click(); return; }
        if (!response.ok) throw new Error('Prediction API failed');

        const data = await response.json();
        batchResultsData = data.results;
        displayResults(batchResultsData);
    } catch (error) {
        console.error(error);
        alert('An error occurred during morphology analysis.');
    } finally {
        loadingState.classList.add('hidden');
        analyzeBtn.disabled = false;
        loadPatients(); // update counter logic quietly
    }
});

function displayResults(results) {
    resultsContainer.classList.remove('hidden');
    const summaryStats = document.getElementById('summary-stats');
    const listElement = document.getElementById('batch-results-list');
    listElement.innerHTML = '';
    
    let counts = { 'Normal Sperm': 0, 'Abnormal Sperm': 0, 'Non-Sperm': 0 };
    results.forEach(res => counts[res.prediction] = (counts[res.prediction] || 0) + 1);

    summaryStats.innerHTML = `
        <div class="stat-box"><span>Total Files</span><strong>${results.length}</strong></div>
        <div class="stat-box" style="color: var(--success); border-color: rgba(16,185,129,0.2)"><span>Normal</span><strong>${counts['Normal Sperm']}</strong></div>
        <div class="stat-box" style="color: var(--danger); border-color: rgba(239,68,68,0.2)"><span>Abnormal</span><strong>${counts['Abnormal Sperm']}</strong></div>
        <div class="stat-box" style="color: var(--warning); border-color: rgba(245,158,11,0.2)"><span>Non-Sperm</span><strong>${counts['Non-Sperm']}</strong></div>
    `;

    results.forEach(item => {
        let color = 'var(--success)';
        if (item.prediction.includes('Abnormal')) color = 'var(--danger)';
        else if (item.prediction.includes('Non')) color = 'var(--warning)';

        const card = document.createElement('div');
        card.className = 'result-card';
        card.innerHTML = `
            <div class="images-container">
                <div class="image-wrapper">
                    <span class="image-label">Original</span>
                    <img src="data:image/jpeg;base64,${item.original_base64}" alt="Original">
                </div>
                ${item.heatmap_base64 ? `
                <div class="image-wrapper">
                    <span class="image-label">AI Highlight</span>
                    <img src="data:image/jpeg;base64,${item.heatmap_base64}" alt="Heatmap">
                </div>` : ''}
            </div>
            <div class="result-info">
                <h4>${item.filename}</h4>
                <div class="prediction" style="color: ${color};">
                    ${item.prediction} <span class="conf">(${item.confidence})</span>
                </div>
                <div class="prob-mini-list">
                    ${Object.entries(item.probabilities).map(([k, v]) => `
                        <div class="prob-mini-item">${k.replace('_', ' ')}: ${v.toFixed(1)}%</div>
                    `).join('')}
                </div>
            </div>
        `;
        listElement.appendChild(card);
    });
}

exportBtn.addEventListener('click', () => {
    if(batchResultsData.length === 0) return;
    let csv = "Patient_ID,Filename,Prediction,Confidence,Abnormal_Sperm_Prob,Non-Sperm_Prob,Normal_Sperm_Prob\n";
    batchResultsData.forEach(item => {
        let pat = patientIdInput.value.trim() || 'Unknown';
        let row = `"${pat}","${item.filename}","${item.prediction}",${item.confidence.replace('%','')},${item.probabilities['Abnormal_Sperm'].toFixed(2)},${item.probabilities['Non-Sperm'].toFixed(2)},${item.probabilities['Normal_Sperm'].toFixed(2)}`;
        csv += row + "\n";
    });
    const link = document.createElement("a");
    link.href = encodeURI("data:text/csv;charset=utf-8," + csv);
    link.download = `morphology_report_${patientIdInput.value.trim()}_${new Date().toISOString().slice(0,10)}.csv`;
    link.click();
});

// ======= DATA FETCHING API CALLS =======
async function fetchWithAuth(url) {
    const token = localStorage.getItem('access_token');
    const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` }});
    if (res.status === 401) { logoutBtn.click(); throw new Error('Unauthorized'); }
    return res.json();
}

async function loadPatients() {
    try {
        const patients = await fetchWithAuth('/patients');
        const tbody = document.getElementById('patients-table-body');
        if(!tbody) return;
        tbody.innerHTML = '';
        patients.forEach(p => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>#${p.id}</td>
                <td><a href="#" class="browse-link" onclick="viewPatientHistory('${p.identifier}'); return false;"><strong>${p.identifier}</strong></a></td>
                <td>${new Date(p.created_at).toLocaleDateString()}</td>
                <td><span style="background: #e0e7ff; color: #3730a3; padding: 2px 8px; border-radius: 12px; font-weight:600;">${p.sample_count} Scans</span></td>
            `;
            tbody.appendChild(tr);
        });
    } catch(err) { console.error("Failed to load patients", err); }
}

async function loadAnalyses() {
    try {
        const analyses = await fetchWithAuth('/analyses');
        const tbody = document.getElementById('analyses-table-body');
        if(!tbody) return;
        tbody.innerHTML = '';
        analyses.forEach(a => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${new Date(a.created_at).toLocaleString()}</td>
                <td><strong>${a.patient_identifier}</strong></td>
                <td>SMP-${a.sample_id}</td>
                <td>${a.total_images} cells</td>
                <td><button class="action-btn outline-btn" style="padding: 0.3rem 0.6rem; font-size:0.8rem;" onclick='openDetailsModal(${JSON.stringify(a.predictions).replace(/'/g, "&#39;")})'>View Report</button></td>
            `;
            tbody.appendChild(tr);
        });
    } catch(err) { console.error("Failed to load analyses", err); }
}

// Modal handling
const detailsModal = document.getElementById('details-modal');
const phModal = document.getElementById('patient-history-modal');

document.querySelectorAll('.close-modal').forEach(btn => {
    btn.addEventListener('click', (e) => {
        const parentModal = e.target.closest('.modal');
        if (parentModal) {
            parentModal.classList.add('hidden');
        }
    });
});

window.viewPatientHistory = async function(identifier) {
    try {
        const data = await fetchWithAuth(`/patients/${encodeURIComponent(identifier)}/analyses`);
        document.getElementById('ph-patient-id').textContent = identifier;
        const tbody = document.getElementById('ph-table-body');
        tbody.innerHTML = '';
        if(data.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;">No scans recorded.</td></tr>';
        } else {
            data.forEach(a => {
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td>${new Date(a.created_at).toLocaleString()}</td>
                    <td>SMP-${a.sample_id}</td>
                    <td>${a.total_images} frames</td>
                    <td><button class="action-btn outline-btn" style="padding: 0.3rem 0.6rem; font-size:0.8rem;" onclick='openDetailsModal(${JSON.stringify(a.predictions).replace(/'/g, "&#39;")})'>View Report</button></td>
                `;
                tbody.appendChild(tr);
            });
        }
        phModal.classList.remove('hidden');
    } catch(e) {
        alert("Failed to load patient history.");
    }
}

window.openDetailsModal = function(predictions) {
    const content = document.getElementById('modal-body-content');
    content.innerHTML = '<div style="display: flex; flex-direction: column; gap: 1rem;">' + predictions.map(p => `
        <div style="display:flex; gap:1rem; border:1px solid #e2e8f0; padding:1rem; border-radius:8px;">
            <div style="display:flex; gap:0.5rem">
                ${p.original_img ? `<img src="${p.original_img}" style="width:80px;height:80px;border-radius:6px;object-fit:cover;">` : ''}
                ${p.heatmap_img ? `<img src="${p.heatmap_img}" style="width:80px;height:80px;border-radius:6px;object-fit:cover;">` : ''}
            </div>
            <div>
                <p style="font-weight:600; font-size:1.1rem; margin-bottom:5px;">${p.prediction} <span style="font-weight:normal;opacity:0.6;">(${p.confidence}%)</span></p>
                <p style="font-size:0.85rem; color:#64748b; word-break:break-all;">File: ${p.filename}</p>
            </div>
        </div>
    `).join('') + '</div>';
    detailsModal.classList.remove('hidden');
};

// ======= ADMIN / USER MANAGEMENT =======
document.getElementById('create-user-btn')?.addEventListener('click', async () => {
    const msgEl = document.getElementById('create-user-msg');
    const u = document.getElementById('new-username').value.trim();
    const p = document.getElementById('new-password').value;
    const r = document.getElementById('new-role').value;
    
    if(!u || !p) {
        msgEl.textContent = 'Please provide both username and password.';
        msgEl.style.color = 'var(--danger)';
        return;
    }
    
    try {
        const token = localStorage.getItem('access_token');
        const res = await fetch('/users', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({username: u, password: p, role: r})
        });
        
        const data = await res.json();
        
        if(!res.ok) {
            msgEl.style.color = 'var(--danger)';
            msgEl.textContent = data.detail || 'Error creating user.';
            if (res.status === 401 || res.status === 403) {
                setTimeout(() => logoutBtn.click(), 2000);
            }
        } else {
            msgEl.style.color = 'var(--success)';
            msgEl.textContent = `User '${u}' highly secured and registered!`;
            document.getElementById('new-username').value = '';
            document.getElementById('new-password').value = '';
            // reset message after 5 seconds
            setTimeout(() => { msgEl.textContent = ''; }, 5000);
        }
    } catch(err) {
        msgEl.style.color = 'var(--danger)';
        msgEl.textContent = 'Failed to communicate with server.';
    }
});
