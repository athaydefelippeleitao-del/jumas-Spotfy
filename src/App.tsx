/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { Songbook } from './components/Songbook';
import { LoadingScreen, useOpeningImage } from './components/LoadingScreen';
import { AuthModal } from './components/AuthModal';
import { OfflineBanner } from './components/OfflineBanner';
import { useAuth } from './contexts/AuthContext';

const OPENING_DURATION_MS = 3000;

export default function App() {
  const { user, loading: authLoading } = useAuth();
  const image = useOpeningImage();
  const [opening, setOpening] = React.useState(true);
  const [resetToken, setResetToken] = React.useState<string>();

  useEffect(() => {
    const timer = window.setTimeout(() => setOpening(false), OPENING_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    function openRecoveryLink() {
      const token = new URLSearchParams(window.location.hash.slice(1)).get('redefinir-senha');
      if (!token) return;
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      setResetToken(token);
    }
    openRecoveryLink();
    window.addEventListener('hashchange', openRecoveryLink);
    return () => window.removeEventListener('hashchange', openRecoveryLink);
  }, []);

  useEffect(() => {
    // Fetch app icon and set as favicon (fire and forget)
    const fetchAppIcon = async (retries = 3) => {
      try {
        const res = await fetch('/api/settings/app-icon');
        if (res.ok) {
          const data = await res.json();
          if (data.url && data.url !== '/logo.png') {
            let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
            if (!link) {
              link = document.createElement('link');
              link.rel = 'icon';
              document.getElementsByTagName('head')[0].appendChild(link);
            }
            link.href = data.url;
            link.removeAttribute('type');

            let appleLink = document.querySelector("link[rel~='apple-touch-icon']") as HTMLLinkElement;
            if (!appleLink) {
              appleLink = document.createElement('link');
              appleLink.rel = 'apple-touch-icon';
              document.getElementsByTagName('head')[0].appendChild(appleLink);
            }
            appleLink.href = data.url;
          }
        }
      } catch (error) {
        if (retries > 0) {
          setTimeout(() => fetchAppIcon(retries - 1), 1000);
        }
      }
    };
    fetchAppIcon();
  }, []);

  return (
    <div className="min-h-screen flex flex-col font-sans text-text-primary bg-bg-secondary transition-colors duration-300">
      <OfflineBanner />
      {(authLoading || opening) && <LoadingScreen image={image} />}
      {!authLoading && user && !resetToken && (
        <div style={{ display: opening ? 'none' : 'contents' }}>
          <Songbook key={user.id} />
        </div>
      )}
      {!authLoading && !opening && (!user || resetToken) && (
        <AuthModal image={image} onClose={() => setResetToken(undefined)} resetToken={resetToken} />
      )}
    </div>
  );
}
