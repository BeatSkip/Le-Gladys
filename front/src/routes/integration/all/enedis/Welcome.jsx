import { Component } from 'preact';
import { connect } from 'unistore/preact';
import { Text, Localizer, MarkupText } from 'preact-i18n';
import { Link } from 'preact-router/match';
import cx from 'classnames';
import get from 'get-value';

import withIntlAsProp from '../../../../utils/withIntlAsProp';
import EnedisPage from './EnedisPage';
import { buildUsagePointDevicePayload } from './usagePointDeviceBuilder';
import { stripDeviceStatesForSave } from '../../../../utils/device';

const CONSO_API_URL = 'https://conso.boris.sh';

// The Linky data comes from Conso API (conso.boris.sh), a free open-source
// relay of the Enedis "data connect" API: the owner of the meter consents on
// the Enedis site and gets a token for their meter(s). The token is stored on
// the instance, the data never goes through a third party of Gladys.
class EnedisConfigPage extends Component {
  state = {
    loading: true,
    saving: false,
    token: '',
    configured: false,
    usagePoints: [],
    devices: [],
    error: null,
    created: 0,
    syncStarted: false
  };

  load = async () => {
    this.setState({ loading: true, error: null });
    try {
      const [configuration, devices] = await Promise.all([
        this.props.httpClient.get('/api/v1/service/enedis/config'),
        this.props.httpClient.get('/api/v1/service/enedis/device')
      ]);
      this.setState({
        configured: configuration.configured,
        usagePoints: configuration.usage_points || [],
        devices
      });
    } catch (e) {
      console.error(e);
      this.setState({ error: 'load' });
    }
    this.setState({ loading: false });
  };

  // one device per meter of the token, the ones already there are kept as is
  createMissingDevices = async usagePoints => {
    const devices = await this.props.httpClient.get('/api/v1/service/enedis/device');
    const enedisService = await this.props.httpClient.get('/api/v1/service/enedis');
    const missing = usagePoints.filter(
      usagePointId => !devices.some(device => device.external_id === `enedis:${usagePointId}`)
    );
    for (const usagePointId of missing) {
      const device = buildUsagePointDevicePayload({
        usagePointId,
        serviceId: enedisService.id,
        intlDictionary: this.props.intl.dictionary
      });
      // sequential on purpose: one meter at a time
      // eslint-disable-next-line no-await-in-loop
      await this.props.httpClient.post('/api/v1/device', stripDeviceStatesForSave(device));
    }
    return missing.length;
  };

  save = async e => {
    e.preventDefault();
    const token = this.state.token.trim();
    if (!token) {
      return;
    }
    this.setState({ saving: true, error: null, created: 0, syncStarted: false });
    try {
      const configuration = await this.props.httpClient.post('/api/v1/service/enedis/config', { token });
      const usagePoints = configuration.usage_points || [];
      const created = await this.createMissingDevices(usagePoints);
      // the first sync fetches up to 3 years of history: started right away
      await this.props.httpClient.post('/api/v1/service/enedis/sync');
      this.setState({ token: '', created, syncStarted: true });
      await this.load();
    } catch (err) {
      console.error(err);
      const message = get(err, 'response.data.message') || '';
      this.setState({ error: message.includes('ENEDIS_INVALID_TOKEN') ? 'invalidToken' : 'save' });
    }
    this.setState({ saving: false });
  };

  componentDidMount() {
    this.load();
  }

  render({ user }, { loading, saving, token, configured, usagePoints, devices, error, created, syncStarted }) {
    return (
      <EnedisPage user={user}>
        <div class="card">
          <div class="card-header">
            <h1 class="card-title">
              <Text id="integration.enedis.welcome.title" />
            </h1>
          </div>
          <div class="card-body">
            <div class={cx('dimmer', { active: loading })}>
              <div class="loader" />
              <div class="dimmer-content">
                <p>
                  <Text id="integration.enedis.welcome.longDescription" />
                </p>
                <p>
                  <MarkupText id="integration.enedis.consoApi.description" />
                </p>
                <ol>
                  <li>
                    <Text id="integration.enedis.consoApi.step1" />{' '}
                    <a href={CONSO_API_URL} target="_blank" rel="noopener noreferrer">
                      conso.boris.sh
                    </a>
                  </li>
                  <li>
                    <Text id="integration.enedis.consoApi.step2" />
                  </li>
                  <li>
                    <Text id="integration.enedis.consoApi.step3" />
                  </li>
                </ol>
                {error && (
                  <p class="alert alert-danger">
                    <Text id={`integration.enedis.consoApi.error.${error}`} />
                  </p>
                )}
                {configured && (
                  <div class="alert alert-success">
                    <Text
                      id="integration.enedis.consoApi.connected"
                      fields={{ count: usagePoints.length, usagePoints: usagePoints.join(', ') }}
                    />
                    {syncStarted && (
                      <div class="mt-2">
                        <Text id="integration.enedis.consoApi.syncStarted" fields={{ created }} />{' '}
                        <Link href="/dashboard/settings/jobs">
                          <Text id="integration.enedis.consoApi.jobsLink" />
                        </Link>
                      </div>
                    )}
                  </div>
                )}
                <form onSubmit={this.save}>
                  <div class="form-group">
                    <label class="form-label" for="enedis-token">
                      <Text id="integration.enedis.consoApi.tokenLabel" />
                    </label>
                    <Localizer>
                      <textarea
                        id="enedis-token"
                        class="form-control"
                        rows="3"
                        autocomplete="off"
                        spellcheck={false}
                        value={token}
                        onInput={e => this.setState({ token: e.target.value })}
                        placeholder={
                          configured ? (
                            <Text id="integration.enedis.consoApi.tokenReplacePlaceholder" />
                          ) : (
                            <Text id="integration.enedis.consoApi.tokenPlaceholder" />
                          )
                        }
                      />
                    </Localizer>
                  </div>
                  <button type="submit" class="btn btn-primary" disabled={saving || !token.trim()}>
                    <Text id="integration.enedis.consoApi.save" />
                  </button>
                  {configured && devices.length > 0 && (
                    <Link href="/dashboard/integration/device/enedis/usage-points" class="btn btn-outline-secondary ml-2">
                      <Text id="integration.enedis.consoApi.seeMeters" />
                    </Link>
                  )}
                </form>
              </div>
            </div>
          </div>
        </div>
      </EnedisPage>
    );
  }
}

export default connect('user,httpClient', {})(withIntlAsProp(EnedisConfigPage));
