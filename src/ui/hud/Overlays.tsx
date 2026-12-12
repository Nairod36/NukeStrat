import { memo } from 'react';
import { Version } from '../Version';
import { HelpBody, KeysList } from '../help';
import { useCtl, useUi } from './context';

export const PauseMenu = memo(function PauseMenu() {
  const ctl = useCtl();
  const overlay = useUi((s) => s.overlay);
  if (overlay !== 'pause') return null;
  return (
    <div id="pausemenu" className="overlay dim">
      <div className="panel dialog">
        <h2>{ctl.session ? 'En ligne · la partie continue' : 'Pause'}</h2>
        <div className="dialog-btns">
          <button type="button" id="btn-resume" className="primary" onClick={() => ctl.togglePause(false)}>
            Reprendre
          </button>
          <button type="button" onClick={() => ctl.openHelp()}>
            Aide
          </button>
          <button type="button" hidden={!!ctl.session} id="btn-restart-same" onClick={() => ctl.restart()}>
            Recommencer cette carte
          </button>
          <button type="button" id="btn-quit" onClick={() => ctl.quit()}>
            Menu principal
          </button>
        </div>
        <Version />
        <h3>Contrôles</h3>
        <KeysList compact />
      </div>
    </div>
  );
});

export const HelpOverlay = memo(function HelpOverlay() {
  const ctl = useCtl();
  const overlay = useUi((s) => s.overlay);
  if (overlay !== 'help') return null;
  return (
    <div id="helpscreen" className="overlay dim" onMouseDown={(e) => e.target === e.currentTarget && ctl.closeHelp()}>
      <div className="panel dialog helpdlg">
        <div className="helpdlg-head">
          <h2>Comment jouer</h2>
          <button type="button" className="primary" onClick={() => ctl.closeHelp()}>
            Fermer (H)
          </button>
        </div>
        <div className="helpdlg-body">
          <HelpBody />
        </div>
      </div>
    </div>
  );
});

export const EndScreen = memo(function EndScreen() {
  const ctl = useCtl();
  const end = useUi((s) => s.end);
  if (!end) return null;
  return (
    <div id="endscreen" className="overlay dim">
      <div className={'panel dialog end' + (end.win ? ' win' : ' lose')}>
        <h1 id="end-title">{end.title}</h1>
        <p id="end-text">{end.text}</p>
        <div className="dialog-btns">
          <button type="button" hidden={!!ctl.session} id="btn-restart" className="primary" onClick={() => ctl.restart()}>
            Rejouer
          </button>
          <button type="button" id="btn-continue" onClick={() => ctl.dismissEnd()}>
            Continuer à regarder
          </button>
          <button type="button" id="btn-end-menu" onClick={() => ctl.quit()}>
            Menu principal
          </button>
        </div>
      </div>
    </div>
  );
});
