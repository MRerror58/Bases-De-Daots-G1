export function campo(nombre, etiqueta, valor = '', atributos = 'required', tipo = 'text') {
    return `<label class="form-group"><span class="info-label">${etiqueta}</span>
        <input class="form-control" name="${nombre}" type="${tipo}" value="${escapeHTML(valor)}" ${atributos}>
    </label>`;
}

export function selector(nombre, etiqueta, opciones, actual) {
    return `<div class="form-group"><label for="opcion-${nombre}">${etiqueta}</label>
        <select class="form-control" name="${nombre}" id="opcion-${nombre}" required data-native-select="true">
        ${opciones.map(([valor, texto]) => `<option value="${escapeHTML(valor)}" ${valor === actual ? 'selected' : ''}>${escapeHTML(texto)}</option>`).join('')}
        </select></div>`;
}

export function formulario(titulo, campos, guardar, texto = 'Guardar') {
    const panel = document.getElementById('contenido-detalle');
    document.getElementById('titulo-detalle').textContent = titulo;
    panel.innerHTML = `<form>
        <div class="form-grid">${campos}</div>
        <p role="alert" hidden></p>
        <div class="form-actions">
            <button class="btn btn-secondary" type="button" onclick="closeModal('detalle')">Cancelar</button>
            <button class="btn ${texto === 'Eliminar' ? 'btn-danger' : 'btn-primary'}">${texto}</button>
        </div>
    </form>`;
    const form = panel.querySelector('form');
    const aviso = form.querySelector('[role="alert"]');
    form.onsubmit = async evento => {
        evento.preventDefault();
        const boton = form.querySelector('button:last-child');
        if (boton.disabled) return;
        boton.disabled = true;
        aviso.hidden = true;
        try {
            await guardar(Object.fromEntries(new FormData(form)));
            if (form.isConnected) closeModal('detalle');
        } catch (error) {
            aviso.textContent = error.message;
            aviso.hidden = false;
        } finally {
            boton.disabled = false;
        }
    };
    openModal('detalle');
    panel.closest('.modal').scrollTop = 0;
    form.querySelector('input, select')?.focus();
}
