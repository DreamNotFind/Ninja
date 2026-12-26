// 房主面板：局内按 H 打开（仅房主）。踢人 / 封禁 / 移交房主 / 重开对局 / 广播公告。
// 所有操作交给服务器裁决（越权会被反作弊记录），客户端只做展示与请求。
/**
 * @param {object} o
 * @param {()=>object|null} o.getSession 返回 NetSession（含 room / you / roster / myId）
 * @param {(cmd:string, opts?:object)=>boolean} o.send  发送房主命令
 * @param {(msg:string)=>void} o.toast
 * @param {()=>boolean} o.isBusy  是否有其他模态打开
 */
export function createHostPanel({ getSession, send, toast }) {
  const root = document.getElementById('host-panel');
  if (!root) return { isOpen: () => false, open() {}, close() {} };

  const list = document.getElementById('host-list');
  const closeBtn = document.getElementById('host-close');
  const restartBtn = document.getElementById('host-restart');
  const announceForm = document.getElementById('host-announce-form');
  const announceInput = document.getElementById('host-announce');
  const roleNote = document.getElementById('host-note');

  let open = false;

  function render() {
    const s = getSession();
    const roster = s && Array.isArray(s.roster) ? s.roster : [];
    const myId = s ? s.myId : 0;
    const isHost = s && s.you && s.you.host;
    if (roleNote) roleNote.textContent = isHost ? '你拥有房主权限，可管理房间玩家' : '只有房主能执行这些操作';
    restartBtn.disabled = !isHost;
    list.innerHTML = '';
    for (const r of roster) {
      const row = document.createElement('div');
      row.className = 'host-row';
      const name = document.createElement('b');
      name.className = 'host-name';
      name.textContent = r.name;
      if (r.id === myId) name.textContent += '（你）';
      if (r.host) name.textContent += ' · 房主';
      row.appendChild(name);
      const actions = document.createElement('div');
      actions.className = 'host-actions';
      if (isHost && r.id !== myId) {
        const transfer = document.createElement('button');
        transfer.type = 'button';
        transfer.className = 'host-btn';
        transfer.textContent = '移交房主';
        transfer.onclick = () => { send('transfer', { target: r.id }); close(); };
        const kick = document.createElement('button');
        kick.type = 'button';
        kick.className = 'host-btn warn';
        kick.textContent = '踢出';
        kick.onclick = () => { send('kick', { target: r.id }); close(); };
        const ban = document.createElement('button');
        ban.type = 'button';
        ban.className = 'host-btn danger';
        ban.textContent = '封禁 10 分钟';
        ban.onclick = () => { send('ban', { target: r.id }); toast('已请求封禁该玩家 10 分钟'); close(); };
        actions.append(transfer, kick, ban);
      }
      row.appendChild(actions);
      list.appendChild(row);
    }
  }

  function openBox() {
    open = true;
    root.hidden = false;
    render();
  }

  function close() {
    open = false;
    root.hidden = true;
  }

  closeBtn.addEventListener('click', close);
  restartBtn.addEventListener('click', () => {
    if (confirm('确定重开对局？所有玩家将回到大厅等待开始。')) {
      send('restart');
      close();
    }
  });
  announceForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = announceInput.value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    announceInput.value = '';
    if (text) send('announce', { text });
    close();
  });
  announceInput.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') { e.preventDefault(); close(); }
    e.stopPropagation();
  });
  root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });

  return {
    isOpen: () => open,
    open: openBox,
    close,
    render,
  };
}
