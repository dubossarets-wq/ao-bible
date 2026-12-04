// Выбор перевода над списком книг: недавние — в один щелчок, «Все переводы и языки…» — полный выбор
// с поиском и языками (то же окно, что на телефоне).
import React, { useEffect } from 'react';
import { ChevronDown, Check, Library } from 'lucide-react';
import { useApp } from '../App.jsx';
import { usePersistentState } from '../core/storage.js';
import { shortName } from '../core/moduleShort.js';
import { t } from '../core/i18n.js';
import { usePopover, focusFirst } from './TopBar.jsx';

export default function ModuleMenu() {
  const { panes, bibles, setPaneModule, openSheet } = useApp();
  const pane = panes[0];
  const module = bibles.find((b) => b.id === pane?.moduleId) || bibles[0];
  const [recent, setRecent] = usePersistentState('desk.recentModules', []);
  const pop = usePopover();
  useEffect(() => {
    if (module) setRecent((r) => [module.id, ...r.filter((x) => x !== module.id)].slice(0, 6));
  }, [module?.id]);
  const list = recent.map((id) => bibles.find((b) => b.id === id)).filter(Boolean);
  const short = shortName(module);
  return (
    <div className="dk-pop-wrap dk-module" ref={pop.wrap}>
      <button className="dk-module-btn" aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen((o) => !o)} aria-label={t('Перевод: {name}. Сменить перевод', { name: module?.name })}>
        <span className="dk-module-short">{short}</span>
        {module?.name && module.name !== short && <span className="dk-module-name">{module.name}</span>}
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {pop.open && (
        <div className="dk-pop dk-menu dk-menu-module" role="menu" aria-label={t('Перевод')} ref={focusFirst} onKeyDown={pop.onMenuKey}>
          <div className="dk-menu-label">{t('Недавние переводы')}</div>
          {list.map((m) => (
            <button
              key={m.id}
              role="menuitemradio"
              aria-checked={m.id === module?.id}
              className="dk-menu-item"
              onClick={() => {
                setPaneModule(0, m.id);
                pop.setOpen(false);
              }}
            >
              <span className="dk-mi-check">{m.id === module?.id && <Check size={15} />}</span>
              <span className="dk-mi-short">{shortName(m)}</span>
              {m.name !== shortName(m) && <span className="dk-mi-name">{m.name}</span>}
            </button>
          ))}
          <div className="dk-menu-sep" role="separator" />
          <button
            role="menuitem"
            className="dk-menu-item"
            onClick={() => {
              pop.setOpen(false);
              openSheet('modules', 0);
            }}
          >
            <span className="dk-mi-check">
              <Library size={15} />
            </span>
            <span className="dk-mi-name">{t('Все переводы и языки…')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
