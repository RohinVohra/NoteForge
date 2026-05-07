// ===== PDF.js worker setup =====
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// ===== DOM Elements =====
const apiKeyInput = document.getElementById('apiKey');
const toggleApiKeyBtn = document.getElementById('toggleApiKey');
const modelSelect = document.getElementById('modelSelect');
const dropZone = document.getElementById('dropZone');
const fileInput = document.getElementById('fileInput');
const filePreview = document.getElementById('filePreview');
const fileNameEl = document.getElementById('fileName');
const fileSizeEl = document.getElementById('fileSize');
const fileRemoveBtn = document.getElementById('fileRemove');
const generateBtn = document.getElementById('generateBtn');
const progressContainer = document.getElementById('progressContainer');
const progressFill = document.getElementById('progressFill');
const progressText = document.getElementById('progressText');
const progressPercent = document.getElementById('progressPercent');
const outputSection = document.getElementById('outputSection');
const notesContent = document.getElementById('notesContent');
const copyBtn = document.getElementById('copyBtn');
const downloadBtn = document.getElementById('downloadBtn');
const toast = document.getElementById('toast');
const toastMessage = document.getElementById('toastMessage');

// ===== State =====
let selectedFile = null;
let rawMarkdown = '';

// ===== API Key Visibility Toggle =====
toggleApiKeyBtn.addEventListener('click', () => {
  const isPassword = apiKeyInput.type === 'password';
  apiKeyInput.type = isPassword ? 'text' : 'password';
});

// ===== Persist API key in localStorage =====
const savedKey = localStorage.getItem('gemini_api_key');
if (savedKey) apiKeyInput.value = savedKey;
apiKeyInput.addEventListener('input', () => {
  localStorage.setItem('gemini_api_key', apiKeyInput.value.trim());
  updateGenerateBtn();
});

// ===== File Upload =====
dropZone.addEventListener('click', () => fileInput.click());

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('drag-over');
});

dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('drag-over');
});

dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file && file.type === 'application/pdf') {
    handleFile(file);
  } else {
    showToast('Please upload a valid PDF file', 'error');
  }
});

fileInput.addEventListener('change', (e) => {
  if (e.target.files[0]) handleFile(e.target.files[0]);
});

fileRemoveBtn.addEventListener('click', () => {
  selectedFile = null;
  fileInput.value = '';
  filePreview.classList.remove('active');
  dropZone.style.display = '';
  updateGenerateBtn();
});

function handleFile(file) {
  if (file.size > 20 * 1024 * 1024) {
    showToast('File size exceeds 20MB limit', 'error');
    return;
  }
  selectedFile = file;
  fileNameEl.textContent = file.name;
  fileSizeEl.textContent = formatSize(file.size);
  filePreview.classList.add('active');
  dropZone.style.display = 'none';
  updateGenerateBtn();
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(1) + ' MB';
}

function updateGenerateBtn() {
  generateBtn.disabled = !selectedFile || !apiKeyInput.value.trim();
}

// ===== Progress Helpers =====
function showProgress(text, percent) {
  progressContainer.classList.add('active');
  progressText.textContent = text;
  progressPercent.textContent = percent + '%';
  progressFill.style.width = percent + '%';
}

function hideProgress() {
  progressContainer.classList.remove('active');
}

// ===== Toast =====
function showToast(message, type = 'error') {
  toast.className = 'toast ' + type;
  toastMessage.textContent = message;
  toast.classList.add('visible');
  setTimeout(() => toast.classList.remove('visible'), 4000);
}

// ===== Note Type Prompts =====
function getNotePrompt(type) {
  const prompts = {
    detailed: `You are an expert study assistant. Generate comprehensive, well-structured study notes from the following PDF content. Include:
- Clear headings and subheadings organized by topic
- Key concepts explained thoroughly with examples where relevant
- Important definitions, formulas, and facts highlighted
- Relationships between concepts
- Use bullet points and numbered lists for clarity
Format the output in clean Markdown.`,

    summary: `You are an expert study assistant. Generate a concise summary of the following PDF content. Include:
- Executive overview (2-3 sentences)
- Key takeaways as bullet points
- Main arguments or themes
- Critical data points or statistics
- Conclusion and implications
Keep it brief but comprehensive. Format in clean Markdown.`,

    cornell: `You are an expert study assistant. Generate Cornell-style notes from the following PDF content. Structure as follows:
## Main Notes
Detailed notes organized by topic with clear headings.

## Cue Questions
Key questions that test understanding of each topic section (at least 8-10 questions).

## Summary
A comprehensive summary paragraph (150-200 words) capturing the essence of the material.

Format the output in clean Markdown.`
  };
  return prompts[type] || prompts.detailed;
}

// ===== Extract Text from PDF =====
async function extractPDFText(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const totalPages = pdf.numPages;
  let fullText = '';

  for (let i = 1; i <= totalPages; i++) {
    showProgress(`Extracting text — page ${i} of ${totalPages}`, Math.round((i / totalPages) * 40));
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items.map(item => item.str).join(' ');
    fullText += `\n--- Page ${i} ---\n${pageText}`;
  }

  return fullText;
}

// ===== Call Gemini API =====
async function callGeminiAPI(text, noteType) {
  const apiKey = apiKeyInput.value.trim();
  const model = modelSelect.value;
  const prompt = getNotePrompt(noteType);

  // Truncate if too long (Gemini has token limits)
  const maxChars = 300000;
  const truncatedText = text.length > maxChars
    ? text.substring(0, maxChars) + '\n\n[... content truncated due to length ...]'
    : text;

  showProgress('Sending to Gemini AI...', 50);

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const body = {
    contents: [{
      parts: [{
        text: `${prompt}\n\n---\n\nPDF CONTENT:\n\n${truncatedText}`
      }]
    }],
    generationConfig: {
      temperature: 0.3,
      maxOutputTokens: 65536,
    }
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const errorMsg = errorData?.error?.message || `API error: ${response.status}`;
    throw new Error(errorMsg);
  }

  showProgress('Processing response...', 80);

  const data = await response.json();
  const content = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!content) throw new Error('No content in API response. The PDF may not contain extractable text.');

  return content;
}

// ===== Render Markdown =====
function renderMarkdown(md) {
  marked.setOptions({
    breaks: true,
    gfm: true,
  });
  return marked.parse(md);
}

// ===== Generate Notes =====
generateBtn.addEventListener('click', async () => {
  if (!selectedFile || !apiKeyInput.value.trim()) return;

  const noteType = document.querySelector('input[name="noteType"]:checked').value;

  // UI state
  generateBtn.classList.add('loading');
  generateBtn.disabled = true;
  document.querySelector('.btn-text').textContent = 'Generating...';
  outputSection.classList.remove('active');

  try {
    // Step 1: Extract PDF text
    showProgress('Reading PDF...', 5);
    const pdfText = await extractPDFText(selectedFile);

    if (!pdfText.trim() || pdfText.trim().length < 50) {
      throw new Error('Could not extract enough text from this PDF. It may be scanned/image-based.');
    }

    // Step 2: Call Gemini API
    showProgress('Generating notes with AI...', 50);
    const markdown = await callGeminiAPI(pdfText, noteType);
    rawMarkdown = markdown;

    // Step 3: Render
    showProgress('Rendering notes...', 95);
    notesContent.innerHTML = renderMarkdown(markdown);

    // Show output
    showProgress('Complete!', 100);
    setTimeout(() => {
      hideProgress();
      outputSection.classList.add('active');
      outputSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      showToast('Notes generated successfully!', 'success');
    }, 500);

  } catch (err) {
    hideProgress();
    showToast(err.message, 'error');
    console.error('Generation error:', err);
  } finally {
    generateBtn.classList.remove('loading');
    generateBtn.disabled = false;
    document.querySelector('.btn-text').textContent = 'Generate Notes';
    updateGenerateBtn();
  }
});

// ===== Copy Notes =====
copyBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(rawMarkdown);
    copyBtn.classList.add('copied');
    copyBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> Copied!`;
    setTimeout(() => {
      copyBtn.classList.remove('copied');
      copyBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Copy`;
    }, 2000);
  } catch {
    showToast('Failed to copy to clipboard', 'error');
  }
});

// ===== Download Notes =====
downloadBtn.addEventListener('click', () => {
  if (!rawMarkdown) return;
  const filename = selectedFile
    ? selectedFile.name.replace('.pdf', '') + '_notes.md'
    : 'notes.md';
  const blob = new Blob([rawMarkdown], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
});

// ===== Init =====
updateGenerateBtn();
