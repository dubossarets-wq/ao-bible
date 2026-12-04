// Раскладка экрана: на телефоне (уже 900 px) внизу — панель вкладок, на планшете и компьютере — только верхняя панель.
import { useEffect, useState } from 'react';

export const PHONE_MQ = '(max-width: 899.98px)';
const query = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(PHONE_MQ) : null);
export const isPhoneLayout = () => !!query()?.matches;

export function usePhoneLayout() {
  const [on, setOn] = useState(isPhoneLayout);
  useEffect(() => {
    const mq = query();
    if (!mq) return;
    const upd = () => setOn(mq.matches);
    upd();
    mq.addEventListener?.('change', upd);
    return () => mq.removeEventListener?.('change', upd);
  }, []);
  return on;
}

// Компьютер и планшет в альбомной ориентации: своя раскладка (src/desktop). Телефон в любой ориентации
// (в альбомной он шире 900, но ниже 560) и iPad в портрете остаются с мобильной читалкой — она не меняется.
export const DESK_MQ = '(min-width: 900px) and (min-height: 560px)';
const deskQuery = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(DESK_MQ) : null);
export const isDesktopLayout = () => !!deskQuery()?.matches;

export function useDesktopLayout() {
  const [on, setOn] = useState(isDesktopLayout);
  useEffect(() => {
    const mq = deskQuery();
    if (!mq) return;
    const upd = () => setOn(mq.matches);
    upd();
    mq.addEventListener?.('change', upd);
    return () => mq.removeEventListener?.('change', upd);
  }, []);
  return on;
}
