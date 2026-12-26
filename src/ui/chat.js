// 联机聊天界面：局内按 T 打开输入框，回车发送；消息气泡逐条显示，几秒后淡出
/**
 * @param {object} o
 * @param {()=>boolean} o.isOpen   是否有其他模态（菜单 / 选枪面板 / 地图 / 计分板）打开
 * @param {(text:string)=>boolean} o.send   发送消息
 * @param {(msg:object)=>void} o.onMessage  收到消息（由 main 调 addMessage）
 */
export function createChatUI({ send }) {
  const root = document.getElementById('chat');
  const log = document.getElementById('chat-log');
  const form = document.getElementById('chat-form');
  const input = document.getElementById('chat-input');

  let open = false;

  function addMessage(entry) {
    if (!log) return;
    root.hidden = false;
    form.hidden = !open;
    log.classList.remove('idle');
    const row = document.createElement('div');
    row.className = 'chat-msg' + (entry.self ? ' self' : '');
    const name = document.createElement('b');
    name.className = 'chat-name';
    name.textContent = entry.name;
    name.style.color = entry.color || '#ffffff';
    const text = document.createElement('span');
    text.className = 'chat-text';
    text.textContent = entry.text;
    row.append(name, text);
    log.appendChild(row);
    // 保留最近 50 条，避免 DOM 无限增长
    while (log.children.length > 50) log.removeChild(log.firstChild);
    log.scrollTop = log.scrollHeight;
    // 非输入状态下自动淡出（保留在 DOM 里，重新打开可见）
    if (!open) fadeTimer();
  }

  let fadeT = 0;
  function fadeTimer() {
    if (fadeT) clearTimeout(fadeT);
    fadeT = setTimeout(() => {
      if (!open && log) log.classList.add('idle');
    }, 4000);
  }

  function openBox() {
    open = true;
    form.hidden = false;
    root.classList.add('typing');
    root.hidden = false;
    log.classList.remove('idle');
    input.value = '';
    input.focus();
  }

  function closeBox() {
    open = false;
    form.hidden = true;
    root.classList.remove('typing');
    log.scrollTop = log.scrollHeight;
    fadeTimer();
    input.blur();
    input.value = '';
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    input.value = '';
    if (text) send(text);
    closeBox();
  });

  input.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      e.preventDefault();
      closeBox();
    }
    e.stopPropagation();
  });

  return {
    isOpen: () => open,
    openBox,
    closeBox,
    addMessage,
    toggle() { (open ? closeBox() : openBox()); },
  };
}
