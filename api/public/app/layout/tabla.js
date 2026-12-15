let solicitar;

export function configurarTablas(consulta) {
    solicitar = consulta;
}

function movimientoReducido() {
    return document.documentElement.dataset.motion === 'reduced'
        || matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// La página saliente permanece solo durante la transición. La nueva ya tiene sus datos.
async function reemplazar(marco, nueva, sentido) {
    const anterior = marco.firstElementChild;
    if (!anterior || !marco.offsetWidth) {
        marco.replaceChildren(nueva);
        return;
    }
    const desde = anterior.offsetHeight;
    marco.style.height = desde + 'px';
    anterior.inert = true;
    anterior.classList.add('pagina-saliente');
    marco.append(nueva);
    const hasta = nueva.offsetHeight;
    const recorrido = sentido * (movimientoReducido() ? 12 : 100);
    const duracion = 200;

    function dibujar(t) {
        const progreso = t * t * (3 - 2 * t);
        marco.style.height = (desde + (hasta - desde) * progreso) + 'px';
        anterior.style.transform = `translate3d(${-recorrido * progreso}%, 0, 0)`;
        nueva.style.transform = `translate3d(${recorrido * (1 - progreso)}%, 0, 0)`;
        anterior.style.opacity = 1 - progreso;
        nueva.style.opacity = progreso;
    }

    try {
        // Pintar la posición inicial antes de empezar a contar los 200 ms.
        dibujar(0);
        await new Promise(resolve => {
            requestAnimationFrame(inicio => {
                function avanzar(ahora) {
                    const t = Math.min(1, (ahora - inicio) / duracion);
                    dibujar(t);
                    if (t < 1) requestAnimationFrame(avanzar);
                    else resolve();
                }
                requestAnimationFrame(avanzar);
            });
        });
    } finally {
        anterior.remove();
        nueva.style.removeProperty('transform');
        nueva.style.removeProperty('opacity');
        marco.style.removeProperty('height');
    }
}

export function tabla({ id, titulo, columnas, buscar, opciones, fila, detalle, acciones, crear, clave }) {
    const seccion = document.getElementById(id);
    seccion.setAttribute('aria-labelledby', 'titulo-' + id);
    seccion.innerHTML = `
        <div class="section-head-split">
            <h2 id="titulo-${id}">${titulo}</h2>
            <span class="pagination-info" role="status"></span>
        </div>
        ${buscar ? `<div class="toolbar">
            <div class="toolbar-search">
                <svg class="toolbar-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                    <circle cx="10" cy="10" r="7"/><path d="M15 15L22 22"/>
                </svg>
                <input type="search" placeholder="${buscar}" aria-label="${buscar}">
            </div>
            ${opciones ? `<div class="toolbar-actions">
                <label class="sr-only" for="filtro-${id}">Filtrar ${titulo}</label>
                <select class="form-control" id="filtro-${id}">
                    ${opciones.map(nombre => `<option>${nombre}</option>`).join('')}
                </select>
            </div>` : ''}
        </div>` : ''}
        <div class="paginas-tabla" id="paginas-${id}"></div>
        <nav class="pagination" aria-label="Páginas de ${titulo}" hidden>
            <button class="page-btn" data-paso="-1" disabled>Anterior</button>
            <div class="pagination-pages"></div>
            <button class="page-btn" data-paso="1" disabled>Siguiente</button>
        </nav>
        <div class="tamano-pagina" role="group" aria-label="Filas por página de ${titulo}" hidden>
            <label for="limite-${id}">Filas por página</label>
            <button class="page-btn" data-ajuste="-1" aria-label="Mostrar una fila menos" disabled>−</button>
            <select data-native-select="true" id="limite-${id}">
                ${Array.from({ length: 15 }, (_, i) => `<option>${i + 6}</option>`).join('')}
            </select>
            <button class="page-btn" data-ajuste="1" aria-label="Mostrar una fila más">+</button>
        </div>`;

    if (crear) {
        const boton = document.createElement('button');
        boton.className = 'btn btn-primary';
        boton.textContent = crear[0];
        boton.onclick = crear[1];
        seccion.querySelector('.section-head-split').append(boton);
    }
    const campo = seccion.querySelector('input');
    const filtro = seccion.querySelector('.toolbar select');
    const marco = seccion.querySelector('.paginas-tabla');
    const paginas = seccion.querySelector('.pagination');
    const numeros = paginas.querySelector('.pagination-pages');
    const [anterior, siguiente] = paginas.querySelectorAll('[data-paso]');
    const ajuste = seccion.querySelector('.tamano-pagina');
    const limite = ajuste.querySelector('select');
    const [menos, mas] = seccion.querySelectorAll('[data-ajuste]');
    const estado = seccion.querySelector('[role="status"]');
    let pagina = 1;
    let cantidad = 6;
    let visibles = [];
    let peticion;
    let espera;
    let transicion = Promise.resolve();

    function botones(item, indice) {
        const lista = acciones?.(item) ?? [];
        if (detalle) lista.push(['Ver ficha']);
        return lista.map(([etiqueta], posicion) =>
            `<button class="btn btn-sm ${posicion ? 'btn-secondary' : 'btn-primary'}" data-fila="${indice}" data-accion="${posicion}">${etiqueta}</button>`
        ).join(' ');
    }

    function construir(filas) {
        const vista = document.createElement('div');
        vista.className = 'table-wrapper';
        vista.tabIndex = 0;
        vista.setAttribute('role', 'region');
        vista.setAttribute('aria-labelledby', 'titulo-' + id);
        const contenido = filas.map((item, indice) =>
            `<tr>${fila(item)}${acciones || detalle ? `<td>${botones(item, indice)}</td>` : ''}</tr>`
        ).join('');
        vista.innerHTML = `<table class="data-table" aria-labelledby="titulo-${id}">
            <thead><tr>${columnas.map(nombre => `<th scope="col">${nombre}</th>`).join('')}</tr></thead>
            <tbody>${contenido || `<tr><td class="table-empty" colspan="${columnas.length}">${campo?.value || filtro?.selectedIndex
                ? 'No hay coincidencias. Prueba otra búsqueda o filtro.' : 'Sin registros.'}</td></tr>`}</tbody>
        </table>`;
        return vista;
    }

    function controles(total) {
        const paginasTotal = Math.max(1, Math.ceil(total / cantidad));
        const inicio = total ? (pagina - 1) * cantidad + 1 : 0;
        paginas.hidden = paginasTotal <= 1;
        ajuste.hidden = total < 6;
        estado.textContent = paginas.hidden
            ? (total === 1 ? '1 registro' : `${total} registros`)
            : `${inicio}–${inicio + visibles.length - 1} de ${total} · Página ${pagina} de ${paginasTotal}`;
        const foco = document.activeElement;
        const focoEnNumero = numeros.contains(foco);
        const primero = Math.max(1, Math.min(pagina - 2, paginasTotal - 4));
        numeros.replaceChildren();
        for (let i = primero; !paginas.hidden && i <= Math.min(primero + 4, paginasTotal); i++) {
            const boton = document.createElement('button');
            boton.className = 'page-btn';
            boton.dataset.pagina = i;
            boton.textContent = i;
            boton.setAttribute('aria-label', 'Página ' + i);
            if (i === pagina) {
                boton.classList.add('active');
                boton.setAttribute('aria-current', 'page');
            }
            numeros.append(boton);
        }
        anterior.disabled = pagina === 1;
        siguiente.disabled = pagina === paginasTotal;
        limite.value = cantidad;
        menos.disabled = cantidad === 6;
        mas.disabled = cantidad === 20;
        if (!paginas.hidden && (focoEnNumero || ([anterior, siguiente].includes(foco) && foco.disabled))) {
            numeros.querySelector('[aria-current]').focus({ preventScroll: true });
        }
        if ([menos, mas].includes(foco) && foco.disabled) limite.focus({ preventScroll: true });
    }

    async function cargar(destino = pagina, tamano = cantidad) {
        clearTimeout(espera);
        peticion?.abort();
        const controlador = new AbortController();
        peticion = controlador;
        const { signal } = controlador;
        const params = new URLSearchParams({ pagina: destino, limite: tamano });
        if (campo) {
            params.set('q', campo.value.trim());
            if (filtro) params.set('filtro', filtro.selectedIndex);
        }
        if (clave) params.set('clave', clave);
        marco.setAttribute('aria-busy', 'true');
        try {
            await transicion;
            if (signal.aborted || !seccion.isConnected) return;
            const datos = await solicitar('/tablas/' + id + '?' + params, { signal });
            if (signal.aborted || !seccion.isConnected) return;
            const sentido = tamano === cantidad ? Math.sign(datos.pagina - pagina) : 0;
            marco.inert = true;
            transicion = reemplazar(marco, construir(datos.filas), sentido);
            await transicion;
            visibles = datos.filas;
            pagina = datos.pagina;
            cantidad = tamano;
            controles(datos.total);
            if (sentido && !signal.aborted && marco.getBoundingClientRect().top < 0 && !seccion.closest('.modal')) {
                marco.scrollIntoView({ behavior: movimientoReducido() ? 'instant' : 'smooth' });
            }
        } catch (error) {
            if (signal.aborted) return;
            limite.value = cantidad;
            estado.textContent = 'No se pudo actualizar la tabla.';
            throw error;
        } finally {
            if (peticion === controlador) {
                marco.inert = false;
                marco.setAttribute('aria-busy', 'false');
            }
        }
    }

    const cambiar = (...args) => cargar(...args).catch(error => showToast(error.message, 'error'));
    campo?.addEventListener('input', () => {
        peticion?.abort();
        clearTimeout(espera);
        espera = setTimeout(() => cambiar(1), 220);
    });
    filtro?.addEventListener('change', () => cambiar(1));
    paginas.onclick = evento => {
        const boton = evento.target.closest('button');
        if (!boton || boton.disabled || marco.ariaBusy === 'true') return;
        const destino = Number(boton.dataset.pagina) || pagina + Number(boton.dataset.paso);
        if (destino !== pagina) cambiar(destino);
    };
    function ajustar(n) {
        cambiar(Math.floor((pagina - 1) * cantidad / n) + 1, n);
    }
    limite.onchange = () => ajustar(Number(limite.value));
    menos.onclick = () => ajustar(cantidad - 1);
    mas.onclick = () => ajustar(cantidad + 1);

    marco.addEventListener('click', evento => {
        const boton = evento.target.closest('[data-fila]');
        if (!boton) return;
        const item = visibles[boton.dataset.fila];
        const accion = acciones?.(item)[boton.dataset.accion];
        if (accion) return accion[1]();
        const { nombre, contenido, historial } = detalle(item);
        document.getElementById('titulo-detalle').textContent = nombre;
        document.getElementById('contenido-detalle').innerHTML = contenido;
        document.querySelector('#detalle .modal').scrollTop = 0;
        openModal('detalle');
        if (historial) {
            const destino = document.createElement('div');
            destino.id = historial.id;
            document.getElementById('contenido-detalle').append(destino);
            tabla(historial)().catch(error => showToast(error.message, 'error'));
        }
    });
    return cargar;
}

export function ficha(campos) {
    return `<dl class="ficha">${Object.entries(campos).map(([nombre, valor]) =>
        `<div><dt class="info-label">${nombre}</dt><dd>${escapeHTML(valor ?? 'Sin registrar')}</dd></div>`
    ).join('')}</dl>`;
}

export function fecha(valor) {
    return valor ? valor.slice(0, 10).split('-').reverse().join('/') : 'Pendiente';
}
