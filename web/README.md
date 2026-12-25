# Web de Vispas

Página oficial. Archivos estáticos, sin dependencias ni paso de build: lo que hay en esta carpeta es lo que se publica.

## Verla en local

```bash
python3 -m http.server 5180 --directory web
```

Hace falta un servidor: con `file://` el navegador no carga los módulos de JavaScript.

## Publicarla

- **Cloudflare Pages:** conecta el repositorio, deja vacío el comando de build y pon `web` como directorio de salida.
- **GitHub Pages:** publicar desde una rama solo admite la raíz o `/docs`, así que elige *GitHub Actions* como origen y sube la carpeta `web` con `actions/upload-pages-artifact`.

Todas las rutas son relativas, así que funciona igual en un dominio propio que en `/vispas/`. Con dominio propio, cambia `og:image` en `index.html`: ahora apunta a la copia del repositorio en `main`.

## Qué hay dentro

- `js/releases.js` consulta el último release de GitHub y rellena enlaces, versión y tamaños. Si falla, los botones llevan a la página de releases. No hay que tocar nada al publicar una versión.
- `js/scenes.js` anima las escenas con los personajes, nombres y burbujas de la app.
- `js/app/` es una copia literal de `app/src/js`. Si cambia el arte de la app, se vuelve a copiar:

  ```bash
  (cd app/src/js && tar cf - dom.js draw/{atmosphere,body,bubble,character,facets,hair,outfit,palette,screen}.js room/{labels,player}.js) | tar xf - -C web/js/app
  ```

- `img/*.svg` son los decorados y el primer fotograma de cada escena, sacados de ese mismo dibujo. Es lo que se ve al instante, o sin JavaScript.
