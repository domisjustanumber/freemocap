import React from 'react';
import { useTranslation } from 'react-i18next';
import { useAutoUpdate } from '@/hooks/useAutoUpdate';
import { EXTERNAL_URLS } from '@/constants/external-urls';
import { currentInstallKind } from '@/constants/install-kind';

const bannerStyle: React.CSSProperties = {
    position: 'fixed',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 'var(--z-drawer)',
    borderTop: '1px solid var(--color-bg-elevated)',
};

const availableBannerStyle: React.CSSProperties = {
    ...bannerStyle,
    backgroundColor: 'var(--color-banner-update)',
    color: 'var(--color-banner-text)',
    justifyContent: 'center',
    padding: '8px 44px',
    borderTop: '1px solid var(--color-danger-surface)',
};

const upToDateBannerStyle: React.CSSProperties = {
    ...bannerStyle,
    backgroundColor: 'var(--color-banner-ok)',
    color: 'var(--color-banner-text)',
    justifyContent: 'center',
    padding: '8px 44px',
};

const dismissButtonStyle: React.CSSProperties = {
    position: 'absolute',
    right: '12px',
    width: '28px',
    height: '28px',
    padding: 0,
    border: 'none',
    borderRadius: '4px',
    background: 'transparent',
    color: 'inherit',
    fontSize: '20px',
    lineHeight: 1,
    cursor: 'pointer',
};

export const UpdateBanner: React.FC = () => {
    const { t } = useTranslation();
    const {
        status,
        version,
        progress,
        errorMessage,
        installUpdate,
        dismissUpdate,
    } = useAutoUpdate();
    // The snap and the Flatpak get their updates from their store, so the notice tells the
    // user where to update (ADR-22S3).
    const installKind = currentInstallKind();

    if (status === 'idle' ||
        status === 'checking') {
        return null;
    }

    if (status === 'up-to-date') {
        return (
            <div
                className="update-banner"
                style={upToDateBannerStyle}
            >
                <span
                    className="text sm"
                    style={{ textAlign: 'center' }}
                >
                    <strong>
                        FreeMoCap {version} is up to date
                    </strong>
                </span>
            </div>
        );
    }


    if (status === 'error') {
        return (
            <div
                className="update-banner update-banner-error"
                style={bannerStyle}
            >
                <span className="text sm">
                    {t('updateError')}: {errorMessage}
                </span>
            </div>
        );
    }

    if (status === 'downloading') {
        return (
            <div
                className="update-banner update-banner-info"
                style={bannerStyle}
            >
                <span className="text sm">
                    {t('downloading')} {version && `v${version}`}
                </span>

                <div className="update-progress-track">
                    <div
                        className="update-progress-fill"
                        style={{ width: `${progress}%` }}
                    />
                </div>
            </div>
        );
    }

    if (status === 'ready') {
        return (
            <div
                className="update-banner update-banner-success"
                style={bannerStyle}
            >
                <span className="text sm">
                    {t('downloadComplete')} — v{version}
                </span>

                <button
                    className="button sm"
                    onClick={installUpdate}
                >
                    {t('restartToUpdate')}
                </button>
            </div>
        );
    }

    return (
        <div
            className="update-banner"
            style={availableBannerStyle}
        >
            <span
                className="text sm"
                style={{ textAlign: 'center' }}
            >
                <strong>
                    FreeMoCap {version} is available
                </strong>
                {' — '}
                {installKind === 'snap'
                    ? 'The snap updates itself soon, or you can update it now in your software app.'
                    : installKind === 'flatpak' ? 'Get the new Flatpak at: ' : 'Download it at: '}
                {installKind !== 'snap' && <a
                    href={EXTERNAL_URLS.DOWNLOADS}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                        color: 'inherit',
                        fontWeight: 600,
                        textDecoration: 'underline',
                    }}
                >
                    FreeMoCap.org
                </a>}
            </span>

            <button
                onClick={dismissUpdate}
                aria-label="Hide this update notification"
                title="Hide until the next update"
                style={dismissButtonStyle}
            >
                ×
            </button>
        </div>
    );
};
