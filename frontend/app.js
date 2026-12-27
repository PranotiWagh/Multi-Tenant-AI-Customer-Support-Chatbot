if (localStorage.getItem("token")) {
  window.location.href = "/dashboard";
}

// --- Live Website Preview Controls ---
const bizNameInput = document.getElementById("demo-biz-name");
const colorPicker = document.getElementById("demo-color");
const colorHex = document.getElementById("demo-color-hex");
const welcomeInput = document.getElementById("demo-welcome");
const logoUpload = document.getElementById("demo-logo-upload");
const presetBtns = document.querySelectorAll(".preset-logo");

const mockSiteTitle = document.getElementById("mock-site-title");
const previewTitle = document.getElementById("preview-title");
const previewHeader = document.getElementById("preview-header");
const previewBubble = document.getElementById("preview-bubble");
const previewSendBtn = document.getElementById("preview-send-btn");
const previewHeaderLogo = document.getElementById("preview-header-logo");
const previewBubbleLogo = document.getElementById("preview-bubble-logo");
const previewMessages = document.getElementById("preview-messages");
const previewPopup = document.getElementById("preview-popup");

let currentLogoDataUrl = "";
let currentLogoIcon = "💬";

function renderLogo(el, sizePx) {
  if (currentLogoDataUrl) {
    el.innerHTML = `<img src="${currentLogoDataUrl}" alt="Logo" style="width:${sizePx}px;height:${sizePx}px;border-radius:50%;object-fit:cover;" />`;
  } else {
    el.textContent = currentLogoIcon;
  }
}

function updatePreview() {
  const name = bizNameInput.value.trim() || "Acme Support";
  const color = colorHex.value.trim() || "#2563eb";
  mockSiteTitle.textContent = name;
  previewTitle.textContent = name;
  previewHeader.style.background = color;
  previewBubble.style.background = color;
  previewSendBtn.style.background = color;
  renderLogo(previewHeaderLogo, 24);
  renderLogo(previewBubbleLogo, 30);
}

function resetWelcome() {
  previewMessages.innerHTML = "";
  appendPreviewMsg("bot", welcomeInput.value.trim() || "Hi! How can I help?");
}

function appendPreviewMsg(role, text) {
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  if (role === "user") {
    div.style.background = colorHex.value.trim() || "#2563eb";
  }
  div.textContent = text;
  previewMessages.appendChild(div);
  previewMessages.scrollTop = previewMessages.scrollHeight;
}

bizNameInput.addEventListener("input", updatePreview);
welcomeInput.addEventListener("input", resetWelcome);

colorPicker.addEventListener("input", () => {
  colorHex.value = colorPicker.value;
  updatePreview();
});
colorHex.addEventListener("input", () => {
  if (/^#[0-9a-fA-F]{6}$/.test(colorHex.value)) {
    colorPicker.value = colorHex.value;
    updatePreview();
  }
});

presetBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    presetBtns.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentLogoDataUrl = "";
    currentLogoIcon = btn.dataset.icon;
    updatePreview();
  });
});

logoUpload.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    currentLogoDataUrl = reader.result;
    presetBtns.forEach((b) => b.classList.remove("active"));
    updatePreview();
  };
  reader.readAsDataURL(file);
});

previewBubble.addEventListener("click", () => {
  previewPopup.classList.toggle("hidden");
});
document.getElementById("preview-close").addEventListener("click", () => {
  previewPopup.classList.add("hidden");
});

// Demo PDF Upload
document.getElementById("demo-pdf-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("demo-pdf-input");
  const statusEl = document.getElementById("demo-upload-status");
  if (!input.files.length) return;

  const formData = new FormData();
  formData.append("file", input.files[0]);
  statusEl.textContent = "Indexing PDF locally...";
  statusEl.className = "status-msg";

  try {
    const res = await fetch("/api/demo/upload", { method: "POST", body: formData });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Upload failed");
    statusEl.textContent = `Indexed "${data.filename}" (${data.chunk_count} chunks). Ask a question in the preview!`;
    statusEl.className = "status-msg success";
  } catch (err) {
    statusEl.textContent = err.message;
    statusEl.className = "status-msg error";
  }
});

// Demo Chat
document.getElementById("preview-chat-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("preview-chat-input");
  const msg = input.value.trim();
  if (!msg) return;
  appendPreviewMsg("user", msg);
  input.value = "";

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        business_id: "demo",
        business_name: bizNameInput.value.trim() || "Acme Support",
        message: msg,
        session_id: "demo-session",
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Chat error");
    appendPreviewMsg("bot", data.reply);
  } catch (err) {
    appendPreviewMsg("bot", "Error: " + err.message);
  }
});

// --- Auth Tabs & Forms ---
const tabLogin = document.getElementById("tab-login");
const tabRegister = document.getElementById("tab-register");
const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");
const authStatus = document.getElementById("auth-status");

function setAuthStatus(msg, isError = false) {
  authStatus.textContent = msg;
  authStatus.className = "status-msg " + (isError ? "error" : "success");
}

tabLogin.addEventListener("click", () => {
  tabLogin.classList.add("active");
  tabRegister.classList.remove("active");
  loginForm.classList.remove("hidden");
  registerForm.classList.add("hidden");
  setAuthStatus("");
});

tabRegister.addEventListener("click", () => {
  tabRegister.classList.add("active");
  tabLogin.classList.remove("active");
  registerForm.classList.remove("hidden");
  loginForm.classList.add("hidden");
  setAuthStatus("");
});

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  setAuthStatus("Signing in...");
  try {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: document.getElementById("login-email").value.trim(),
        password: document.getElementById("login-password").value,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Login failed");
    localStorage.setItem("token", data.token);
    window.location.href = "/dashboard";
  } catch (err) {
    setAuthStatus(err.message, true);
  }
});

registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  setAuthStatus("Creating account...");
  try {
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        business_name: document.getElementById("reg-business").value.trim(),
        email: document.getElementById("reg-email").value.trim(),
        password: document.getElementById("reg-password").value,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Registration failed");
    localStorage.setItem("token", data.token);
    window.location.href = "/dashboard";
  } catch (err) {
    setAuthStatus(err.message, true);
  }
});

updatePreview();
resetWelcome();

