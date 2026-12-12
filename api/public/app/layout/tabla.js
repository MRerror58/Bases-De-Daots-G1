const porPagina = 6;

function normalizar(valor) {
    return valor.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function tabla({ id, titulo, columnas, buscar, opciones, coincide, texto, fila, detalle, acciones = () => [], crear }) {
    const seccion = document.getElementById(id);
    seccion.setAttribute('aria-labelledby', 'titulo-' + id);
    seccion.innerHTML = `
        <div class="section-head-split">
            <h2 id="titulo-${id}">${titulo}</h2>
            <span class="pagination-info" role="status"></span>
        </div>
        <div class="toolbar">
            <div class="toolbar-search">
                <svg class="toolbar-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                    <circle cx="10" cy="10" r="7"/><path d="M15 15L22 22"/>
                </svg>
                <input type="search" placeholder="${buscar}" aria-label="${buscar}">
            </div>
            <div class="toolbar-actions">
                <label class="sr-only" for="filtro-${id}">Filtrar ${titulo}</label>
                <select class="form-control" id="filtro-${id}">
                    ${opciones.map(nombre => `<option>${nombre}</option>`).join('')}
                </select>
            </div>
        </div>
        <div class="table-wrapper">
            <table class="data-table" aria-labelledby="titulo-${id}">
                <thead><tr>${columnas.map(nombre => `<th scope="col">${nombre}</th>`).join('')}</tr></thead>
                <tbody></tbody>
            </table>
        </div>
        <div class="pagination">
            <button class="page-btn">Anterior</button>
            <span class="pagination-info"></span>
            <button class="page-btn">Siguiente</button>
        </div>`;

    if (crear) {
        const boton = document.createElement('button');
        boton.className = 'btn btn-primary';
        boton.textContent = crear[0];
        boton.onclick = crear[1];
        seccion.querySelector('.section-head-split').append(boton);
    }
    const campo = seccion.querySelector('input');
    const filtro = seccion.querySelector('select');
    const cuerpo = seccion.querySelector('tbody');
    const paginas = seccion.querySelector('.pagination');
    const [anterior, siguiente] = paginas.querySelectorAll('button');
    let registros = [];
    let pagina = 1;
    let visibles = [];

    function botones(item, indice) {
        const lista = acciones(item);
        if (detalle) lista.push(['Ver ficha']);
        return lista.map(([etiqueta], posicion) =>
            `<button class="btn btn-sm ${posicion ? 'btn-secondary' : 'btn-primary'}" data-fila="${indice}" data-accion="${posicion}">${etiqueta}</button>`
        ).join(' ');
    }

    function mostrar() {
        const consulta = normalizar(campo.value.trim());
        const resultados = registros.filter(item =>
            normalizar(texto(item)).includes(consulta) && coincide(item, filtro.selectedIndex));
        const total = resultados.length;
        const cantidad = Math.ceil(total / porPagina);
        pagina = Math.max(1, Math.min(pagina, cantidad));
        const inicio = (pagina - 1) * porPagina;
        visibles = resultados.slice(inicio, inicio + porPagina);
        seccion.querySelector('[role="status"]').textContent = total === 1 ? '1 registro' : `${total} registros`;
        cuerpo.innerHTML = visibles.map((item, indice) =>
            `<tr>${fila(item)}<td>${botones(item, indice)}</td></tr>`
        ).join('') || `<tr><td class="table-empty" colspan="${columnas.length}">${registros.length
            ? 'No hay coincidencias. Prueba otra búsqueda o filtro.' : 'Todavía no hay registros.'}</td></tr>`;
        paginas.hidden = cantidad <= 1;
        paginas.querySelector('span').textContent = `Página ${pagina} de ${cantidad}`;
        anterior.disabled = pagina === 1;
        siguiente.disabled = pagina >= cantidad;
    }

    function filtrar() {
        pagina = 1;
        mostrar();
    }

    campo.addEventListener('input', filtrar);
    filtro.addEventListener('change', filtrar);
    anterior.onclick = () => cambiarPagina(-1);
    siguiente.onclick = () => cambiarPagina(1);

    function cambiarPagina(salto) {
        pagina += salto;
        mostrar();
        seccion.scrollIntoView({ behavior: 'smooth' });
    }

    cuerpo.addEventListener('click', evento => {
        const boton = evento.target.closest('[data-fila]');
        if (!boton) return;
        const item = visibles[boton.dataset.fila];
        const accion = acciones(item)[boton.dataset.accion];
        if (accion) return accion[1]();
        const { nombre, contenido } = detalle(item);
        document.getElementById('titulo-detalle').textContent = nombre;
        document.getElementById('contenido-detalle').innerHTML = contenido;
        document.querySelector('#detalle .modal').scrollTop = 0;
        openModal('detalle');
    });

    return datos => {
        registros = datos;
        mostrar();
    };
}

export function ficha(campos) {
    return `<dl class="ficha">${Object.entries(campos).map(([nombre, valor]) =>
        `<div><dt class="info-label">${nombre}</dt><dd>${escapeHTML(valor ?? 'Sin registrar')}</dd></div>`
    ).join('')}</dl>`;
}

export function fecha(valor) {
    return valor ? valor.split('-').reverse().join('/') : 'Pendiente';
}
