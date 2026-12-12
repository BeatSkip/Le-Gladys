import { Component } from 'preact';
import { Text } from 'preact-i18n';
import { connect } from 'unistore/preact';
import cx from 'classnames';
import style from './style.css';

class AiModelSelector extends Component {
  state = {
    models: [],
    loading: true,
    loadError: false
  };

  componentDidMount() {
    this.fetchModels();
  }

  fetchModels = async () => {
    try {
      const response = await this.props.httpClient.get('/api/v1/ai/models');
      this.setState({
        models: response.models || [],
        loading: false,
        loadError: false
      });
    } catch (e) {
      console.error(e);
      this.setState({
        loading: false,
        loadError: true
      });
    }
  };

  handleChange = e => {
    if (this.props.onChange) {
      this.props.onChange(e.target.value);
    }
  };

  // providers that list their models (Mistral) offer a choice; the others pick their own
  formatModelLabel = model => (model.priceLabel ? `${model.id} · ${model.priceLabel}` : model.name || model.id);

  render({ value }, { models, loading, loadError }) {
    if (loading || loadError || models.length === 0) {
      return null;
    }
    return (
      <div class={style.modelSelectorWrap}>
        <label class={style.modelSelectorLabel} for="ai-chat-model">
          <Text id="chat.modelSelector.label" />
        </label>
        <select
          id="ai-chat-model"
          class={cx('form-control', 'form-control-sm', style.modelSelector)}
          value={value}
          onChange={this.handleChange}
        >
          <option value="auto">
            <Text id="chat.modelSelector.auto" />
          </option>
          {models.map(model => (
            <option key={model.id} value={model.id}>
              {this.formatModelLabel(model)}
            </option>
          ))}
        </select>
      </div>
    );
  }
}

export default connect('httpClient', {})(AiModelSelector);
