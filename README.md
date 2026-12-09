# Mis cuentas

Aplicación web para gestionar tu dinero repartido en **bolsas**, con inversiones (renta fija y variable), transacciones y paga semanal.

- El **código** está en este repositorio público y se sirve con GitHub Pages.
- Tus **datos** se guardan en un archivo `datos.json` dentro de un repositorio **privado** tuyo.
- Para entrar se usa un **token de GitHub** que solo tiene acceso a ese repositorio privado. El token se guarda únicamente en el navegador del dispositivo donde inicies sesión.

No hace falta instalar nada: es HTML + JavaScript.

---

## Instalación (una sola vez)

### 1. Repositorio público (el código)

1. En GitHub crea un repositorio **público**, por ejemplo `cuentas`.
2. Sube todos los archivos de esta carpeta.
3. Ve a **Settings → Pages**. En *Build and deployment* elige **Deploy from a branch**, rama `main` y carpeta `/ (root)`. Guarda.
4. En un par de minutos la app estará en `https://TU_USUARIO.github.io/cuentas/`.

### 2. Repositorio privado (tus datos)

1. Crea un repositorio **privado**, por ejemplo `cuentas-datos`. Marca *Add a README file* para que tenga la rama `main`.
2. Copia el archivo `plantilla-repo-privado/.github/workflows/foto-quincenal.yml` a ese repositorio en la ruta **`.github/workflows/foto-quincenal.yml`**.
3. Edita la línea `REPO_PUBLICO: TU_USUARIO/TU_REPO_PUBLICO`, por ejemplo `REPO_PUBLICO: pepe/cuentas`.

Esta *GitHub Action* guarda cada **día 1 y 15** una foto de cuánto dinero hay en cada bolsa, aunque no abras la app. Además, la propia app crea la foto que falte cada vez que la abres.

### 3. Token de acceso

1. GitHub → foto de perfil → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. **Expiration**: el máximo que te deje (por ejemplo 1 año). Apúntate cuándo caduca.
3. **Repository access**: *Only select repositories* → elige `cuentas-datos` y `cuentas` (en este último se guarda tu cuenta de acceso, cifrada).
4. **Permissions → Repository permissions → Contents**: **Read and write**.
5. Genera el token y cópialo (empieza por `github_pat_…`).

### 4. Registrarse (una sola vez)

Abre la app, pulsa **Registrarse** y rellena:

- **Nombre de usuario** y **contraseña** (mínimo 8 caracteres): tu cuenta para entrar desde cualquier dispositivo
- **Usuario de GitHub**: tu usuario
- **Repositorio privado de datos**: `cuentas-datos`
- **Archivo de datos**: `datos.json`
- **Token**: el que acabas de crear

Después elige un **PIN** de 4 a 6 números (te lo pide dos veces).

> Si haces tu propia copia del código, cambia `APP_REPO` en `js/storage.js` por `TU_USUARIO/TU_REPO_PUBLICO`.

### Entrar desde otro dispositivo

Abre la app, escribe tu **nombre de usuario y contraseña** en *Iniciar sesión* y elige un PIN para ese dispositivo. No hace falta el token.

### El día a día

En cada dispositivo solo te pedirá el **PIN**: al abrir o recargar la app y cuando vuelvas a ella tras más de 5 minutos en segundo plano. Tras 5 intentos fallidos hay que esperar un poco antes de volver a probar. En **Ajustes** puedes cambiar el PIN, cambiar la contraseña de la cuenta o bloquear la app al momento. Si olvidas el PIN, pulsa *He olvidado el PIN* y vuelve a entrar con tu nombre y contraseña. Si olvidas la contraseña, vuelve a **Registrarte** con el mismo nombre y el token.

Cuando el token caduque, crea uno nuevo y vuelve a **Registrarte** con el mismo nombre.

La primera vez se crea `datos.json` con dos bolsas fijas: **Corto Plazo** e **Inversiones**.

En el móvil abre la web y usa *Añadir a pantalla de inicio* para tenerla como una app.

---

## Cómo funciona

### Bolsas (pestaña Inicio)

- Crea todas las bolsas que quieras con **+ Bolsa**, con su saldo inicial.
- Las **subbolsas** no salen en la gráfica de tarta; su dinero se suma a su bolsa principal. Una bolsa puede tener además dinero suelto.
- **Inversiones** es una bolsa automática: vale lo que valen ahora tus inversiones activas.
- El **histórico** muestra la evolución de cada bolsa y del total. Hay fotos automáticas los días 1 y 15, y puedes guardar una foto o añadir puntos a mano (también de fechas pasadas).
- Los saldos se calculan siempre a partir de los movimientos, así que si editas o borras uno todo se recalcula solo.

### Inversiones

- Están divididas en **renta fija** y **renta variable**, y cada una en **activas** y **vendidas/vencidas**.
- Al crear una inversión eliges la **bolsa de origen**. Sale de ella *cantidad + comisiones* y el dinero pasa a la bolsa Inversiones.
- Botones de cada inversión:
  - **Añadir dinero**: aportaciones periódicas. Salen de la misma bolsa de origen y cada una lleva su comisión.
  - **Retirar dinero**: vuelve a la bolsa de origen el importe menos la *comisión de salida* (puedes poner 0).
  - **Cobrar intereses** (renta fija): van directamente a la bolsa de origen.
  - **Actualizar valor**: el valor de mercado actual.
  - **Vender**: la inversión pasa al histórico y el dinero vuelve a la bolsa de origen. En renta variable la comisión de salida es de 1 € por defecto.
- En **Opciones avanzadas** al crear una inversión:
- **Inversión previa**: márcalo si el dinero ya estaba invertido antes de usar la app; no se resta de ninguna bolsa. Si además marcas **ya vendida**, solo se guarda en el histórico.
- Rentabilidad: `beneficio = valor actual (o venta) + retiradas + intereses − aportado − comisiones` y `% = beneficio / aportado`.
- Las activas se ordenan por valor y las cerradas por fecha de compra. La gráfica muestra el beneficio acumulado en el tiempo y el beneficio de cada inversión.

### Transacciones

Ingresos (por ejemplo la nómina), gastos y transferencias entre bolsas, con fecha (por defecto hoy) y concepto.

La lista de movimientos muestra **todo** el dinero que se mueve: tus transacciones, las pagas y las compras, retiradas, intereses y ventas de inversiones. Toca cualquiera para editarla.

### Paga

Tabla de domingos, uno por fila y el más reciente arriba, con una casilla. Al marcarla se suma el importe (20 € por defecto, editable en cada domingo) a **Corto Plazo**. Se muestran:

- todos los domingos pendientes de marcar;
- los marcados durante el último mes;
- el domingo de la semana siguiente.

Con **Ver todas** se muestran todas.

---

## Seguridad

- El token solo da acceso al repositorio privado de datos y al de la app.
- Tu cuenta se guarda en `cuentas/` de este repositorio público, **cifrada con tu contraseña** (PBKDF2 con 600 000 iteraciones + AES-GCM). Ni el token ni tu nombre aparecen en claro, pero cualquiera puede descargar ese archivo e intentar adivinar la contraseña: usa una **larga y única** (por ejemplo tres o cuatro palabras al azar).
- En el dispositivo, el token se guarda **cifrado con tu PIN** (PBKDF2 + AES-GCM). Sin el PIN no se puede usar. **Cerrar sesión** (en Ajustes) lo borra del dispositivo.
- Un PIN protege bien contra alguien que coja tu móvil, pero tiene pocas combinaciones: si alguien copiara los datos de tu navegador podría probarlas todas. Usa 6 cifras para más seguridad y no lo repitas en otros sitios.
- No inicies sesión en ordenadores compartidos.
- Todas tus webs de GitHub Pages (`TU_USUARIO.github.io/...`) comparten almacenamiento del navegador. No publiques en tu cuenta páginas con código de terceros en el que no confíes.
- En **Ajustes** puedes descargar una copia de seguridad en JSON e importarla. El repositorio privado además guarda el historial de todos los cambios.

## Probar sin GitHub

En la pantalla de inicio de sesión pulsa **Probar sin GitHub (modo local)**. Los datos se guardan solo en ese navegador.
