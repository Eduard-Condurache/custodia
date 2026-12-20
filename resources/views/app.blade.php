<!DOCTYPE html>
<html lang="it">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <meta name="theme-color" content="#203e36">
    <title>Custodia · Archivio personale</title>
    <script>
        (() => {
            let theme;
            try { theme = localStorage.getItem('custodia-theme'); } catch {}
            if (!['light', 'dark'].includes(theme)) {
                theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
            }
            document.documentElement.dataset.theme = theme;
            document.documentElement.style.colorScheme = theme;
            document.querySelector('meta[name="theme-color"]').content = theme === 'dark' ? '#101319' : '#f4f6fa';
        })();
    </script>
    <style>html[data-theme="dark"]{background:#101319}html[data-theme="light"]{background:#f4f6fa}</style>
    @vite('resources/js/app.js')
</head>
<body><div id="app"></div></body>
</html>
