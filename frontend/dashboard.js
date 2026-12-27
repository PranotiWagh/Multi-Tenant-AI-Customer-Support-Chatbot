const token = localStorage.getItem("token");
if (!token) {
  window.location.href = "/";
}

let currentBusiness = null;
const testSessionId = "dashboard-" + Math.random().toString(36).slice(2, 10);

function authHeaders(extra = {}) {
  return {
    Authorization: `Bearer ${token}`,
    ...extra,
  };
}

function setStatus(id, msg, isError = false) {
  const el = document.getElementById(id);
  el.textContent = msg;
  el.className = "status-msg " + (isError ? "error" : "success");
}

function updateLogoPreview(logoUrl) {
  const img = document.getElementById("logo-preview");
  if (logoUrl) {
    img.src = logoUrl;
    img.style.display = "block";
  } else {
    img.style.display = "none";
  }
}

async function loadProfile() {
  const res = await fetch("/api/auth/me", { headers: authHeaders() });
  if (!res.ok) {
    localStorage.removeItem("token");
    window.location.href = "/";
    return;
  }
  const data = await res.json();
  currentBusiness = data.business;

  document.getElementById("biz-name").textContent = currentBusiness.business_name;
  document.getElementById("biz-id").textContent = currentBusiness.id;
  document.getElementById("widget-title").value = currentBusiness.widget_title;
  document.getElementById("welcome-msg").value = currentBusiness.welcome_message;
  document.getElementById("theme-color").value = currentBusiness.theme_color;
  document.getElementById("theme-color-hex").value = currentBusiness.theme_color;
  updateLogoPreview(currentBusiness.logo_url);

  const origin = window.location.origin;
  const embedSnippet = `<script src="${origin}/widget.js" data-business-id="${currentBusiness.id}"><\/script>`;
  document.getElementById("embed-code").textContent = embedSnippet;

  const chatMessages = document.getElementById("chat-messages");
  chatMessages.innerHTML = "";
  appendMessage("bot", currentBusiness.welcome_message);
}

async function loadDocuments() {
  const res = await fetch("/api/documents", { headers: authHeaders() });
  if (!res.ok) return;
  const data = await res.json();
  const list = document.getElementById("doc-list");
  list.innerHTML = "";

  if (!data.documents.length) {
    list.innerHTML = '<li class="doc-item"><span class="doc-meta">No PDFs uploaded yet.</span></li>';
    return;
  }

  for (const doc of data.documents) {
    const li = document.createElement("li");
    li.className = "doc-item";
    li.innerHTML = `
      <div class="doc-meta">
        <strong>${escapeHtml(doc.filename)}</strong>
        <small>${doc.chunk_count} chunks indexed</small>
      </div>
      <button class="btn btn-danger" type="button" data-id="${doc.id}">Delete</button>
    `;
    li.querySelector("button").addEventListener("click", () => deleteDocument(doc.id));
    list.appendChild(li);
  }
}

async function deleteDocument(docId) {
  setStatus("upload-status", "Deleting document...");
  const res = await fetch(`/api/documents/${docId}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (res.ok) {
    setStatus("upload-status", "Document and vectors deleted.");
    loadDocuments();
  } else {
    const data = await res.json();
    setStatus("upload-status", data.detail || "Delete failed", true);
  }
}

function appendMessage(role, text) {
  const box = document.getElementById("chat-messages");
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  div.textContent = text;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

document.getElementById("logout-btn").addEventListener("click", () => {
  localStorage.removeItem("token");
  window.location.href = "/";
});

document.getElementById("upload-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("pdf-input");
  if (!input.files.length) return;

  const formData = new FormData();
  for (const file of input.files) {
    formData.append("files", file);
  }

  setStatus("upload-status", "Uploading and indexing PDFs locally...");
  try {
    const res = await fetch("/api/documents/upload", {
      method: "POST",
      headers: authHeaders(),
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Upload failed");
    input.value = "";
    setStatus("upload-status", `Uploaded ${data.uploaded.length} file(s) successfully.`);
    loadDocuments();
  } catch (err) {
    setStatus("upload-status", err.message, true);
  }
});

document.getElementById("logo-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("logo-input");
  if (!input.files.length) return;

  const formData = new FormData();
  formData.append("file", input.files[0]);
  setStatus("logo-status", "Uploading logo...");
  try {
    const res = await fetch("/api/logo/upload", {
      method: "POST",
      headers: authHeaders(),
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Logo upload failed");
    currentBusiness = data.business;
    updateLogoPreview(data.logo_url);
    input.value = "";
    setStatus("logo-status", "Logo updated!");
  } catch (err) {
    setStatus("logo-status", err.message, true);
  }
});

const colorPicker = document.getElementById("theme-color");
const colorHex = document.getElementById("theme-color-hex");
colorPicker.addEventListener("input", () => {
  colorHex.value = colorPicker.value;
});
colorHex.addEventListener("input", () => {
  if (/^#[0-9a-fA-F]{6}$/.test(colorHex.value)) {
    colorPicker.value = colorHex.value;
  }
});

document.getElementById("widget-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  setStatus("widget-status", "Saving...");
  try {
    const res = await fetch("/api/widget-settings", {
      method: "PUT",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        widget_title: document.getElementById("widget-title").value.trim(),
        welcome_message: document.getElementById("welcome-msg").value.trim(),
        theme_color: colorHex.value.trim(),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Save failed");
    currentBusiness = data.business;
    setStatus("widget-status", "Widget settings saved.");
  } catch (err) {
    setStatus("widget-status", err.message, true);
  }
});

document.getElementById("copy-embed-btn").addEventListener("click", async () => {
  const code = document.getElementById("embed-code").textContent;
  await navigator.clipboard.writeText(code);
  setStatus("copy-status", "Embed code copied to clipboard!");
});

document.getElementById("test-chat-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("test-chat-input");
  const message = input.value.trim();
  if (!message || !currentBusiness) return;

  appendMessage("user", message);
  input.value = "";

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        business_id: currentBusiness.id,
        message,
        session_id: testSessionId,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Chat error");
    appendMessage("bot", data.reply);
  } catch (err) {
    appendMessage("bot", "Error: " + err.message);
  }
});

(async () => {
  await loadProfile();
  await loadDocuments();
})();
