import { defineConfig } from 'vite';

// Link-preview (Open Graph / Twitter) tags per theme: the Pepe build ships from the same source.
const pepe = process.env.VITE_THEME === 'boysclub';
const site = pepe
  ? { url: 'https://pepe-holdem.vercel.app', title: "Pepe Hold'em", img: 'og-pepe.jpg', desc: 'Bitcoin poker with Pepe and the boys. Start a table, send the link, play on your phones.' }
  : { url: 'https://felt-holdem.vercel.app', title: "Felt Hold'em", img: 'og-felt.jpg', desc: "Texas Hold'em with friends. Start a table, send the link, play on your phones." };

export default defineConfig({
  build: { target: 'es2020' },
  server: { host: true },
  plugins: [{
    name: 'theme-meta',
    transformIndexHtml(html) {
      const img = `${site.url}/${site.img}`;
      const tags = [
        `<meta property="og:type" content="website" />`,
        `<meta property="og:url" content="${site.url}" />`,
        `<meta property="og:site_name" content="${site.title}" />`,
        `<meta property="og:image" content="${img}" />`,
        `<meta property="og:image:width" content="1200" />`,
        `<meta property="og:image:height" content="630" />`,
        `<meta name="twitter:card" content="summary_large_image" />`,
        `<meta name="twitter:title" content="${site.title}" />`,
        `<meta name="twitter:description" content="${site.desc}" />`,
        `<meta name="twitter:image" content="${img}" />`,
      ].join('\n    ');
      return html
        .replace(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${site.title}" />`)
        .replace(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${site.desc}" />\n    ${tags}`)
        .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${site.desc}" />`)
        .replace(/<title>[^<]*<\/title>/, `<title>${site.title}</title>`);
    },
  }],
});
