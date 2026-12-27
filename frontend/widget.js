(function () {
  const scriptEl =
    document.currentScript ||
    document.querySelector('script[data-business-id]');
  if (!scriptEl) return;

  const businessId = scriptEl.getAttribute("data-business-id");
  if (!businessId) return;

  const apiBase = new URL(scriptEl.src).origin;
  const sessionId = "visitor-" + Math.random().toString(36).slice(2, 12);

  async function initWidget() {
    let config = {
      widget_title: "Customer Support",
      welcome_message: "Hi! How can I help you today?",
      theme_color: "#2563eb",
      logo_url: "",
    };

    try {
      const res = await fetch(`${apiBase}/api/widget-config/${businessId}`);
      if (res.ok) {
        config = await res.json();
      }
    } catch (_) {
      // Fallback to defaults if config fetch fails
    }

    const host = document.createElement("div");
    host.id = "supportai-widget-root";
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: "open" });
    const color = config.theme_color || "#2563eb";
    const logoSrc = config.logo_url
      ? config.logo_url.startsWith("http")
        ? config.logo_url
        : `${apiBase}${config.logo_url}`
      : "";

    const launcherInner = logoSrc
      ? `<img src="${logoSrc}" alt="Chat" style="width:34px;height:34px;border-radius:50%;object-fit:cover;" />`
      : "💬";

    const headerLogo = logoSrc
      ? `<img src="${logoSrc}" alt="Logo" style="width:24px;height:24px;border-radius:50%;object-fit:cover;margin-right:8px;" />`
      : "";

    shadow.innerHTML = `
      <style>
        :host {
          all: initial;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        .bubble-btn {
          position: fixed;
          bottom: 24px;
          right: 24px;
          width: 58px;
          height: 58px;
          border-radius: 50%;
          border: none;
          background: ${color};
          color: #ffffff;
          font-size: 26px;
          cursor: pointer;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 999999;
          transition: transform 0.15s ease;
        }
        .bubble-btn:hover {
          transform: scale(1.06);
        }
        .popup {
          position: fixed;
          bottom: 94px;
          right: 24px;
          width: 360px;
          max-width: calc(100vw - 32px);
          height: 480px;
          max-height: calc(100vh - 120px);
          background: #ffffff;
          border-radius: 14px;
          box-shadow: 0 12px 36px rgba(0, 0, 0, 0.2);
          display: none;
          flex-direction: column;
          overflow: hidden;
          z-index: 999999;
          border: 1px solid #e2e8f0;
        }
        .popup.open {
          display: flex;
        }
        .header {
          background: ${color};
          color: #ffffff;
          padding: 14px 16px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-weight: 600;
          font-size: 15px;
        }
        .header-left {
          display: flex;
          align-items: center;
        }
        .close-btn {
          background: transparent;
          border: none;
          color: #ffffff;
          font-size: 20px;
          cursor: pointer;
          line-height: 1;
        }
        .messages {
          flex: 1;
          padding: 14px;
          overflow-y: auto;
          background: #f8fafc;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .msg {
          max-width: 82%;
          padding: 9px 13px;
          border-radius: 10px;
          font-size: 14px;
          line-height: 1.45;
          white-space: pre-wrap;
          word-wrap: break-word;
        }
        .msg.bot {
          align-self: flex-start;
          background: #e2e8f0;
          color: #0f172a;
        }
        .msg.user {
          align-self: flex-end;
          background: ${color};
          color: #ffffff;
        }
        .input-row {
          display: flex;
          border-top: 1px solid #e2e8f0;
          background: #ffffff;
        }
        .input-row input {
          flex: 1;
          border: none;
          padding: 12px;
          font-size: 14px;
          outline: none;
        }
        .input-row button {
          border: none;
          background: ${color};
          color: #ffffff;
          padding: 0 16px;
          font-weight: 600;
          font-size: 14px;
          cursor: pointer;
        }
      </style>

      <button class="bubble-btn" aria-label="Open chat">${launcherInner}</button>

      <div class="popup" role="dialog" aria-label="Customer Support Chat">
        <div class="header">
          <div class="header-left">${headerLogo}<span class="title"></span></div>
          <button class="close-btn" aria-label="Close chat">&times;</button>
        </div>
        <div class="messages"></div>
        <form class="input-row">
          <input type="text" placeholder="Type your question..." required />
          <button type="submit">Send</button>
        </form>
      </div>
    `;

    const bubbleBtn = shadow.querySelector(".bubble-btn");
    const popup = shadow.querySelector(".popup");
    const closeBtn = shadow.querySelector(".close-btn");
    const titleEl = shadow.querySelector(".title");
    const messagesEl = shadow.querySelector(".messages");
    const form = shadow.querySelector(".input-row");
    const input = form.querySelector("input");

    titleEl.textContent = config.widget_title || "Customer Support";

    function addMsg(role, text) {
      const div = document.createElement("div");
      div.className = `msg ${role}`;
      div.textContent = text;
      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    addMsg("bot", config.welcome_message || "Hi! How can I help you today?");

    bubbleBtn.addEventListener("click", () => {
      popup.classList.toggle("open");
      if (popup.classList.contains("open")) {
        input.focus();
      }
    });

    closeBtn.addEventListener("click", () => {
      popup.classList.remove("open");
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;

      addMsg("user", text);
      input.value = "";

      try {
        const res = await fetch(`${apiBase}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            business_id: businessId,
            message: text,
            session_id: sessionId,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Request failed");
        addMsg("bot", data.reply);
      } catch (err) {
        addMsg("bot", "Sorry, something went wrong. Please try again.");
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initWidget);
  } else {
    initWidget();
  }
})();
