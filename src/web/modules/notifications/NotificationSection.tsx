import { Bone, Skeleton } from '../../core/Skeleton.tsx';
import { useEffect, useState } from 'react';
import { api } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import { RowIcon } from '../../core/icons.tsx';
import { capabilities, deviceIsOn, supportOf, turnOff, turnOn } from './device.ts';

interface Settings {
  readonly reactions: boolean;
  readonly finished: boolean;
  readonly started: boolean;
  /** FR-COMMENT-005: comments on one's entries and replies to one's comments. */
  readonly comments: boolean;
  /** FR-COMMENT-008: being mentioned. */
  readonly mentions: boolean;
}
type Topic = keyof Settings;
const TOPICS: readonly Topic[] = ['reactions', 'comments', 'mentions', 'finished', 'started'];

/**
 * FR-NOTIF-001: notifications on the Me screen. Each device turns them on for itself (the
 * browser asks first); what one hears about holds for all one's devices, everything at first.
 */
export function NotificationSection() {
  const { t, language } = useI18n();
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ key: string; error: boolean } | null>(null);
  const support = supportOf(capabilities());

  useEffect(() => {
    let live = true;
    void (async () => {
      const result = await api<{ publicKey: string | null; settings: Settings }>('GET', 'notifications');
      if (!live || !result.ok) return;
      const isOn = support === 'yes' && result.data.publicKey !== null && (await deviceIsOn().catch(() => false));
      if (!live) return;
      setPublicKey(result.data.publicKey);
      setSettings(result.data.settings);
      setOn(isOn);
    })();
    return () => {
      live = false;
    };
  }, [support]);

  if (!settings) {
    return (
      <>
        <p className="section-title">{t('notifications.title')}</p>
        <Skeleton className="list">
          <div className="row">
            <Bone shape="title" />
            <span className="grow" />
            <Bone shape="switch" />
          </div>
        </Skeleton>
      </>
    );
  }
  // Nothing to turn on: the server has no key.
  if (publicKey === null) return null;

  const switchDevice = async (wanted: boolean) => {
    setBusy(true);
    setMessage(null);
    if (wanted) {
      const result = await turnOn(publicKey, language);
      setOn(result === 'on');
      if (result !== 'on') setMessage({ key: result === 'denied' ? 'notifications.denied' : 'notifications.failed', error: true });
    } else {
      await turnOff().catch(() => undefined);
      setOn(false);
    }
    setBusy(false);
  };

  const choose = async (topic: Topic, value: boolean) => {
    const next = { ...settings, [topic]: value };
    setSettings(next);
    const result = await api('PUT', 'notifications/settings', next);
    if (!result.ok) {
      setSettings(settings);
      setMessage({ key: 'notifications.failed', error: true });
    }
  };

  const test = async () => {
    setMessage(null);
    const result = await api<{ sent: number }>('POST', 'notifications/test', {});
    setMessage(result.ok ? { key: 'notifications.testSent', error: false } : { key: result.status === 429 ? 'notifications.tooMany' : 'notifications.failed', error: true });
  };

  return (
    <>
      <p className="section-title">{t('notifications.title')}</p>
      <div className="list">
        {support === 'yes' ? (
          <label className="row">
            <RowIcon name="notifications" />
            <span className="grow">{t('notifications.device')}</span>
            <input type="checkbox" role="switch" className="switch" checked={on} disabled={busy} onChange={(event) => void switchDevice(event.target.checked)} />
          </label>
        ) : (
          <p className="row sub">{t(support === 'homeScreenFirst' ? 'notifications.homeScreenFirst' : 'notifications.unsupported')}</p>
        )}
        {on &&
          TOPICS.map((topic) => (
            <label key={topic} className="row sub-row">
              <span className="grow">{t(`notifications.${topic}`)}</span>
              <input type="checkbox" role="switch" className="switch" checked={settings[topic]} onChange={(event) => void choose(topic, event.target.checked)} />
            </label>
          ))}
        {on && (
          <div className="row sub-row">
            <button type="button" className="link" onClick={() => void test()}>
              {t('notifications.test')}
            </button>
          </div>
        )}
      </div>
      {message && (
        <p className={message.error ? 'error saved' : 'sub saved'} role={message.error ? 'alert' : 'status'}>
          {t(message.key)}
        </p>
      )}
    </>
  );
}
