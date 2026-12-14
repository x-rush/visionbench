// 轻量交互：灯箱、榜单排序、作品筛选。无依赖。
(function () {
  // 灯箱
  const lb = document.getElementById('lb');
  if (lb) {
    const img = lb.querySelector('img');
    const cap = lb.querySelector('.cap');
    const close = () => { lb.classList.remove('on'); img.src = ''; };
    lb.addEventListener('click', (e) => { if (e.target === lb || e.target.classList.contains('x')) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    document.querySelectorAll('[data-lightbox]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        img.src = el.getAttribute('data-lightbox');
        cap.textContent = el.getAttribute('data-caption') || '';
        lb.classList.add('on');
      });
    });
  }

  // 榜单：按分数 / 按成本效率 切换
  const table = document.getElementById('board');
  if (table) {
    const sortBtns = document.querySelectorAll('[data-sort]');
    let dir = -1;
    const apply = (key) => {
      const rows = [...table.tBodies[0].rows];
      rows.sort((a, b) => {
        const av = Number(a.dataset[key] ?? 0), bv = Number(b.dataset[key] ?? 0);
        return (av - bv) * dir;
      });
      rows.forEach((r, i) => { table.tBodies[0].appendChild(r); r.cells[0].textContent = i + 1; });
    };
    sortBtns.forEach((b) => b.addEventListener('click', () => {
      sortBtns.forEach((x) => x.setAttribute('aria-pressed', 'false'));
      b.setAttribute('aria-pressed', 'true');
      apply(b.dataset.sort);
    }));
  }

  // 作品墙筛选
  const gal = document.getElementById('gal');
  if (gal) {
    document.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll('[data-filter]').forEach((x) => x.setAttribute('aria-pressed', 'false'));
      b.setAttribute('aria-pressed', 'true');
      const f = b.dataset.filter;
      gal.querySelectorAll('.tile').forEach((t) => {
        t.style.display = (f === 'all' || t.dataset.family === f) ? '' : 'none';
      });
    }));
  }
})();
