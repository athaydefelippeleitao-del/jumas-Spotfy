import React, { Suspense, lazy, useState } from 'react';
import { useTranslation } from 'react-i18next';

// A seção anterior pode estar no cache offline sem este módulo. Permita
// voltar e tentar outra vez, sem desmontar o cabeçalho ou perder a leitura.
export function onDemand<P extends object>(load: () => Promise<React.ComponentType<P>>, modal = false) {
  const create = () => lazy(async () => {
    try {
      return { default: await load() };
    } catch {
      return { default: Unavailable };
    }
  });

  function Unavailable(props: P) {
    const { t } = useTranslation();
    const retry = React.useContext(RetryContext);
    const { onClose } = props as { onClose?: () => void };
    return (
      <div className={modal ? 'modal-wait' : 'load-error'}>
        <div className="load-error" role="alert">
          <p>{t('discovery.network')}</p>
          <button className="p-3" onClick={retry}>{t('library.again')}</button>
          {onClose && <button className="p-3" onClick={onClose}>{t('common.cancel')}</button>}
        </div>
      </div>
    );
  }

  const RetryContext = React.createContext<() => void>(() => {});
  let current = create();
  return function Deferred(props: P) {
    const { t } = useTranslation();
    const [Component, setComponent] = useState(() => current);
    const retry = () => { current = create(); setComponent(() => current); };
    return (
      <RetryContext.Provider value={retry}>
        <Suspense fallback={<div className={modal ? 'modal-wait' : 'load-error'} role="status">{t('common.loading')}</div>}>
          <Component {...props} />
        </Suspense>
      </RetryContext.Provider>
    );
  };
}
