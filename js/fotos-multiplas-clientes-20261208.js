/* Seleção de várias fotos de uma vez no cadastro de clientes.
 * O usuário escolhe todas as fotos, indica qual é cada uma (fachada, interna,
 * rua, CNPJ) e o app coloca cada arquivo no campo correspondente e envia
 * para o servidor, igual ao envio individual. Os campos individuais continuam
 * funcionando normalmente para trocar uma foto específica.
 */
(function () {
  'use strict';

  const SLOTS = [
    { suffix: 'fachada', label: 'Fachada' },
    { suffix: 'interna01', label: 'Interna 01' },
    { suffix: 'interna02', label: 'Interna 02' },
    { suffix: 'interna03', label: 'Interna 03' },
    { suffix: 'rua01', label: 'Externa Rua 01' },
    { suffix: 'rua02', label: 'Externa Rua 02' },
    { suffix: 'cnpj', label: 'CNPJ (opcional)' }
  ];

  let pendingFiles = [];
  let objectUrls = [];

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function releaseUrls() {
    objectUrls.forEach(url => { try { URL.revokeObjectURL(url); } catch (_) {} });
    objectUrls = [];
  }

  function closePanel() {
    const panel = document.getElementById('client-multi-photo-panel');
    if (panel) { panel.innerHTML = ''; panel.style.display = 'none'; }
    const input = document.getElementById('client-multi-photo-input');
    if (input) input.value = '';
    pendingFiles = [];
    releaseUrls();
  }

  function renderPanel() {
    const panel = document.getElementById('client-multi-photo-panel');
    if (!panel) return;
    releaseUrls();
    const options = (selected) => '<option value="">— Não usar —</option>' + SLOTS.map(slot =>
      `<option value="${slot.suffix}" ${slot.suffix === selected ? 'selected' : ''}>${esc(slot.label)}</option>`).join('');
    const cards = pendingFiles.map((file, idx) => {
      const url = URL.createObjectURL(file);
      objectUrls.push(url);
      const def = SLOTS[idx] ? SLOTS[idx].suffix : '';
      return `<div style="border:1px solid var(--border-color); border-radius:6px; padding:6px; display:flex; flex-direction:column; gap:6px;">
        <img src="${url}" alt="" style="width:100%; height:110px; object-fit:cover; border-radius:4px;">
        <select data-multi-photo-index="${idx}" style="font-size:0.75rem;">${options(def)}</select>
      </div>`;
    }).join('');
    const extra = pendingFiles.length > SLOTS.length
      ? `<div style="font-size:0.72rem; color:#f59e0b; margin-bottom:6px;">Você escolheu ${pendingFiles.length} fotos, mas o cadastro tem ${SLOTS.length} campos. As que ficarem em "Não usar" serão ignoradas.</div>`
      : '';
    panel.innerHTML = `${extra}
      <div style="font-size:0.75rem; font-weight:600; margin-bottom:6px;">Indique qual é cada foto:</div>
      <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(130px, 1fr)); gap:8px;">${cards}</div>
      <div id="client-multi-photo-error" style="font-size:0.75rem; color:#ef4444; margin-top:6px;"></div>
      <div style="display:flex; gap:8px; margin-top:10px;">
        <button type="button" class="btn btn-primary" id="btn-client-multi-photo-confirm" style="flex:1; min-height:38px; font-weight:600;">Confirmar e enviar fotos</button>
        <button type="button" class="btn btn-secondary" id="btn-client-multi-photo-cancel" style="min-height:38px; padding:0 16px;">Cancelar</button>
      </div>`;
    panel.style.display = 'block';
  }

  function readAssignments() {
    const selects = Array.from(document.querySelectorAll('#client-multi-photo-panel select[data-multi-photo-index]'));
    const used = new Map();
    const result = [];
    for (const sel of selects) {
      const suffix = sel.value;
      if (!suffix) continue;
      const idx = Number(sel.dataset.multiPhotoIndex);
      if (used.has(suffix)) {
        const label = (SLOTS.find(s => s.suffix === suffix) || {}).label || suffix;
        return { error: `A opção "${label}" foi escolhida para mais de uma foto. Cada campo só pode receber uma foto.` };
      }
      used.set(suffix, idx);
      result.push({ suffix, file: pendingFiles[idx] });
    }
    if (!result.length) return { error: 'Indique qual é pelo menos uma das fotos.' };
    return { items: result };
  }

  function setInputFile(input, file) {
    try {
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      return !!(input.files && input.files[0]);
    } catch (_) {
      return false;
    }
  }

  function getStatusEl(input, suffix) {
    let statusEl = document.getElementById(`upload-status-${suffix}`);
    if (!statusEl) {
      statusEl = document.createElement('div');
      statusEl.id = `upload-status-${suffix}`;
      statusEl.style.cssText = 'margin-top: 6px; font-size: 0.72rem; font-weight: 600; display: flex; align-items: center; gap: 4px;';
      input.parentNode.appendChild(statusEl);
    }
    return statusEl;
  }

  async function uploadOne(suffix, file) {
    const input = document.getElementById(`client-photo-${suffix}`);
    if (!input) return false;
    if (!setInputFile(input, file)) {
      throw new Error('Este navegador não permite preencher o campo automaticamente. Selecione esta foto no campo individual.');
    }
    input.removeAttribute('data-uploaded-url');
    input.removeAttribute('data-upload-id');

    const previewImg = document.getElementById(`preview-img-${suffix}`);
    const container = document.getElementById(`preview-container-${suffix}`);
    if (previewImg) previewImg.src = URL.createObjectURL(file);
    if (container) container.style.display = 'block';

    const statusEl = getStatusEl(input, suffix);
    statusEl.innerHTML = '<span style="color:#f59e0b;">⏳ Compactando imagem...</span>';
    if (!window.TempPhotosCache) window.TempPhotosCache = {};
    try {
      const base64 = await App.compressImageAndGetBase64(file);
      statusEl.innerHTML = '<span style="color:#3b82f6;">🚀 Enviando para o servidor...</span>';
      const cnpjVal = (document.getElementById('client-cnpj')?.value || '').replace(/\D/g, '') || 'temp';
      const savedUrl = await App.uploadBase64ToDatabase(base64, `cliente-${cnpjVal}-${suffix}-${file.name || 'foto'}`, 'clientes');
      if (!savedUrl) throw new Error('Servidor retornou link vazio.');
      input.dataset.uploadedUrl = savedUrl;
      input.dataset.uploadId = savedUrl.includes('/api/uploads/') ? savedUrl.split('/').pop() : '';
      window.TempPhotosCache[suffix] = savedUrl;
      statusEl.innerHTML = '<span style="color:#10b981;">✅ Imagem salva e validada!</span>';
      // Atualiza o rascunho do formulário (form-drafts escuta o evento input).
      try { input.dispatchEvent(new Event('input', { bubbles: true })); } catch (_) {}
      return true;
    } catch (err) {
      console.error(`Erro no envio de várias fotos (${suffix}):`, err);
      statusEl.innerHTML = `<span style="color:#ef4444;">❌ Erro: ${esc(err.message || 'Falha no envio')}. Selecione novamente.</span>`;
      input.removeAttribute('data-uploaded-url');
      input.removeAttribute('data-upload-id');
      delete window.TempPhotosCache[suffix];
      input.value = '';
      if (container) container.style.display = 'none';
      return false;
    }
  }

  async function confirmAssignments() {
    const errorEl = document.getElementById('client-multi-photo-error');
    const parsed = readAssignments();
    if (parsed.error) { if (errorEl) errorEl.textContent = parsed.error; return; }
    if (!window.App || !App.compressImageAndGetBase64 || !App.uploadBase64ToDatabase) {
      if (errorEl) errorEl.textContent = 'O envio de fotos ainda não está disponível. Recarregue a página e tente novamente.';
      return;
    }
    const items = parsed.items;
    closePanel();
    const results = await Promise.all(items.map(item =>
      uploadOne(item.suffix, item.file).catch(err => {
        alert(err.message || String(err));
        return false;
      })
    ));
    const failed = items.filter((_, i) => !results[i]).map(item => (SLOTS.find(s => s.suffix === item.suffix) || {}).label || item.suffix);
    if (failed.length) {
      alert('Algumas fotos não foram enviadas: ' + failed.join(', ') + '. Selecione essas fotos novamente.');
    } else if (window.App && App.showToast) {
      App.showToast(items.length + ' foto(s) enviada(s) com sucesso!');
    }
  }

  document.addEventListener('click', event => {
    const target = event.target;
    if (!target || !target.closest) return;
    if (target.closest('#btn-client-multi-photo')) {
      event.preventDefault();
      document.getElementById('client-multi-photo-input')?.click();
    } else if (target.closest('#btn-client-multi-photo-confirm')) {
      event.preventDefault();
      confirmAssignments();
    } else if (target.closest('#btn-client-multi-photo-cancel')) {
      event.preventDefault();
      closePanel();
    }
  });

  document.addEventListener('change', event => {
    const target = event.target;
    if (!target || target.id !== 'client-multi-photo-input') return;
    // Impede que outros ouvintes de "change" tratem este campo auxiliar.
    event.stopPropagation();
    const files = Array.from(target.files || []).filter(f => !f.type || f.type.startsWith('image/'));
    if (!files.length) { closePanel(); return; }
    pendingFiles = files;
    renderPanel();
  });

  // Ao limpar o formulário (envio concluído ou cancelamento), fecha o painel.
  document.addEventListener('reset', event => {
    if (event.target && event.target.id === 'client-form') closePanel();
  }, true);
})();
