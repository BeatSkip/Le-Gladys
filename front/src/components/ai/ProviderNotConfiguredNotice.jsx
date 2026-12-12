import { Text } from 'preact-i18n';
import { Link } from 'preact-router/match';

// Shown where a feature needs an AI, speech-to-text or text-to-speech provider
// and none is active: one link to the Artificial Intelligence page.
const ProviderNotConfiguredNotice = ({ textId, icon = 'fe-cpu' }) => (
  <div class="alert alert-info d-flex align-items-start">
    <i class={`fe ${icon} mr-2 mt-1`} />
    <div>
      <Text id={textId} />{' '}
      <Link href="/dashboard/integration/communication/openai">
        <Text id="aiProviderNotice.configureLink" />
      </Link>
    </div>
  </div>
);

export default ProviderNotConfiguredNotice;
