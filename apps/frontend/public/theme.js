try { document.documentElement.dataset.theme = localStorage.getItem('bf.theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') } catch (e) {}
