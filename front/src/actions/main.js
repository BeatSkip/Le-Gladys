import createActionsProfilePicture from './profilePicture';
import createActionsDarkMode from './darkMode';
import createActionsExternalIntegrationUpdates from './externalIntegrationUpdates';
import { getDefaultState } from '../utils/getDefaultState';
import { route } from 'preact-router';
import get from 'get-value';
import { isUrlInArray } from '../utils/url';
import { isUnreachableError, isServerError } from '../utils/connectionError';
import { measureClockOffset, isClockOffsetSignificant } from '../utils/clock';

// A server clock does not drift in minutes: re-checking it at most every 5
// minutes (on tab focus, while the notice is displayed) is plenty.
const CLOCK_OFFSET_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

// How long signing out waits for Gladys to revoke the session before going on without it
const LOGOUT_REVOKE_TIMEOUT_MS = 5 * 1000;

// A sign-out is waiting for Gladys to revoke the session
let logoutInProgress = false;

let lastClockOffsetRefresh = 0;
const OPEN_PAGES = ['/signup', '/signup/restore-backup', '/login', '/forgot-password', '/reset-password'];

function createActions(store) {
  const actionsProfilePicture = createActionsProfilePicture(store);
  const actionsDarkMode = createActionsDarkMode(store);
  const actionsExternalIntegrationUpdates = createActionsExternalIntegrationUpdates(store);

  const actions = {
    // message.ai-thinking: sent by Gladys once when the AI starts working on an
    // answer, once when it is done
    setGladysThinkingStatus(state, payload) {
      store.setState({
        gladysIsThinking: Boolean(payload && payload.thinking)
      });
    },
    handleRoute(state, e) {
      store.setState({
        currentUrl: e.url,
        showDropDown: false,
        showCollapsedMenu: false
      });
    },
    toggleDropDown(state) {
      store.setState({
        showDropDown: !state.showDropDown
      });
    },
    closeDropDown() {
      store.setState({
        showDropDown: false
      });
    },
    toggleCollapsedMenu(state) {
      store.setState({
        showCollapsedMenu: !state.showCollapsedMenu
      });
    },
    closeCollapsedMenu() {
      store.setState({
        showCollapsedMenu: false
      });
    },
    redirectToLogin() {
      const returnUrl = window.location.pathname + window.location.search;
      route(`/login?return_url=${encodeURIComponent(returnUrl)}`);
    },
    async refreshTabletMode(state) {
      try {
        const currentSession = await state.httpClient.get('/api/v1/session/tablet_mode');
        store.setState({
          tabletMode: currentSession.tablet_mode
        });
      } catch (e) {
        console.error(e);
      }
    },
    // Writes the current browser session's tablet mode server-side, then syncs
    // the store and the per-session house selector. Shared by the "Tablet Mode"
    // menu (SetTabletMode.jsx) and the ?tablet_mode_house= URL param
    // (routes/dashboard/index.js) so the two activation paths cannot drift.
    // houseSelector === null disables tablet mode. Errors are left to the
    // caller (both call sites already wrap this in their own try/catch).
    async setTabletMode(state, houseSelector) {
      await state.httpClient.post('/api/v1/session/tablet_mode', {
        // != null, not !== null: a Save from the menu before getTabletMode has
        // resolved must not post tablet_mode: true with an undefined house
        tablet_mode: houseSelector != null,
        house: houseSelector
      });
      await actions.refreshTabletMode(state);
      state.session.setTabletModeCurrentHouseSelector(houseSelector);
    },
    async checkSession(state) {
      actionsDarkMode.initDarkMode(state);
      if (isUrlInArray(state.currentUrl, OPEN_PAGES)) {
        return null;
      }
      try {
        await state.session.init();
        if (!state.session.isConnected()) {
          actions.redirectToLogin();
        }
        const tasks = [
          state.httpClient.get('/api/v1/me'),
          actionsProfilePicture.loadProfilePicture(state),
          actions.refreshTabletMode(state)
        ];
        const [user] = await Promise.all(tasks);
        store.setState({
          user,
          // Gladys answered: a previous check that got no answer no longer holds — for the
          // session this check was started for only, like in the catch below
          ...(store.getState().session === state.session ? { gladysUnreachable: false } : {})
        });
        // the "integrations to update" counter is displayed in the header, on
        // every page: it is loaded once the user (and their role) is known,
        // without blocking the rest of the session check
        actionsExternalIntegrationUpdates.refreshExternalIntegrationsToUpdate(state, user);
        // and for a server clock that is off, announced in the header too
        actions.refreshClockOffsetState(state);
            } catch (e) {
        const status = get(e, 'response.status');
        const errorMessageOtherFormat = get(e, 'response.data.message');
        // Only for the session this check was started for: a logout in the meantime owns
        // the state
        const sameSession = store.getState().session === state.session;
        let gladysUnreachable = false;
        if (status === 401 && errorMessageOtherFormat === 'TABLET_IS_LOCKED') {
          route(`/locked${window.location.search}`);
        } else if (status === 401) {
          state.session.reset();
          actions.redirectToLogin();
        } else {
          console.error(e);
          // Gladys did not answer (stopped, restarting, network down) or answered with an
          // error of its own: the page is left with whatever it could not load, so the
          // shell says why (components/header/ConnectionLostNotice.jsx).
          gladysUnreachable = isUnreachableError(e) || isServerError(e);
        }
        // Every other ending is an answer of Gladys: it is there, whatever a previous check
        // concluded. Left set, the notice would follow the user to the page they are sent
        // to, and stay after they signed in again.
        if (sameSession) {
          store.setState({
            gladysUnreachable
          });
        }
      }
    },
    // A server clock that is off breaks scheduled scenes, history and energy
    // without any visible error: the header announces it (ClockOffsetNotice)
    // as soon as the gap with the clock of this device is significant. Called
    // at session check, when the tab regains focus while the notice is
    // displayed, and by the clock card of the System settings (force: true).
    async refreshClockOffsetState(state, { force = false } = {}) {
      if (!force && Date.now() - lastClockOffsetRefresh < CLOCK_OFFSET_REFRESH_INTERVAL_MS) {
        return;
      }
      lastClockOffsetRefresh = Date.now();
      const requestSession = state.session;
      try {
        const measure = await measureClockOffset(state.httpClient);
        if (store.getState().session !== requestSession) {
          return;
        }
        store.setState({
          clockOffset: isClockOffsetSignificant(measure) ? measure.offset : null
        });
      } catch (e) {
        // server unreachable: better no notice than a wrong one
        console.error(e);
      }
    },
    async logout(state, e) {
      e.preventDefault();
      // a second tap while the first one waits for Gladys must not sign out twice
      if (logoutInProgress) {
        return;
      }
      logoutInProgress = true;
      store.setState({ loggingOut: true });
      const closedSession = state.session;
      try {
        const user = closedSession.getUser();
        if (user && user.session_id) {
          // Signing out must always sign out: when the session cannot be revoked (Gladys is
          // unreachable, the session is already gone), this device still forgets it, and it
          // does not wait for a request that may never be answered. A session left on the
          // server expires by itself, and can be revoked from the sessions page.
          const revoke = async () => {
            try {
              await state.httpClient.post(`/api/v1/session/${user.session_id}/revoke`);
            } catch (err) {
              console.error(err);
            }
          };
          let timeout = null;
          const giveUp = new Promise(resolve => {
            timeout = setTimeout(resolve, LOGOUT_REVOKE_TIMEOUT_MS);
          });
          await Promise.race([revoke(), giveUp]);
          clearTimeout(timeout);
        }
        closedSession.reset();
        // The request this sign-out stopped waiting for is still out there. If it ends
        // with a refused token, the HTTP client renews the token and hands it to this
        // session, which would write the user back to the storage and connect again:
        // the next load of the page would be signed in. A closed session keeps nothing.
        closedSession.saveUser = () => {};
        closedSession.connect = () => {};
        // a pending "integrations to update" request must not write the count of
        // the session being closed into the fresh state
        actionsExternalIntegrationUpdates.invalidateExternalIntegrationsToUpdate();
        // the clock throttle must not carry over: logging back in gets a fresh check
        lastClockOffsetRefresh = 0;
        route('/login', true);
        const defaultState = getDefaultState();
        store.setState(defaultState, true);
      } finally {
        logoutInProgress = false;
        // (a sign-out that went through replaced the whole state, this flag included)
        if (store.getState().loggingOut) {
          store.setState({ loggingOut: false });
        }
      }
    }
  };

  return Object.assign(actions, actionsProfilePicture, actionsDarkMode, actionsExternalIntegrationUpdates);
}

export default createActions;
