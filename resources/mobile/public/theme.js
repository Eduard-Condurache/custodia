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
