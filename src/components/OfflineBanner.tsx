import React, { useEffect, useState } from 'react';
import { WifiOff, Wifi } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineBanner() {
  const { t } = useTranslation();
  const online = useOnlineStatus();
  const [notify, setNotify] = useState(!online);
  useEffect(() => {
    if (!online) {
      setNotify(true);
    } else if (notify) {
      const timer = window.setTimeout(() => setNotify(false), 3000);
      return () => window.clearTimeout(timer);
    }
  }, [online, notify]);
  if (online && !notify) return null;
  const Icon = online ? Wifi : WifiOff;
  return (
    <div role="status" className={`connection-banner ${online ? 'bg-emerald-700' : 'bg-gray-800'}`}>
      <Icon size={15} aria-hidden />{t(online ? 'library.online' : 'library.offline')}
    </div>
  );
}
