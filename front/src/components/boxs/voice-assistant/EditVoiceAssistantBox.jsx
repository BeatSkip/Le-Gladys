import { Text } from 'preact-i18n';
import { connect } from 'unistore/preact';

import BaseEditBox from '../baseEditBox';
import RoomSelector from '../../house/RoomSelector';
import { VOICE_MODES } from './VoiceAssistantBox';

const EditVoiceAssistantBox = props => (
  <BaseEditBox {...props} titleKey="dashboard.boxTitle.voice-assistant">
    <div class="form-group">
      <label class="form-label" for="voice-assistant-mode">
        <Text id="dashboard.boxes.voice-assistant.modeLabel" />
      </label>
      <select
        id="voice-assistant-mode"
        class="form-control"
        value={props.box.voice_mode || VOICE_MODES.CONVERSATION}
        onChange={e => props.updateBoxConfig(props.x, props.y, { voice_mode: e.target.value })}
      >
        <option value={VOICE_MODES.CONVERSATION}>
          <Text id="dashboard.boxes.voice-assistant.modeConversation" />
        </option>
        <option value={VOICE_MODES.PUSH_TO_TALK}>
          <Text id="dashboard.boxes.voice-assistant.modePushToTalk" />
        </option>
      </select>
      <small class="form-text text-muted">
        <Text id="dashboard.boxes.voice-assistant.modeHelp" />
      </small>
    </div>
    <div class="form-group">
      <label class="form-label">
        <Text id="dashboard.boxes.voice-assistant.roomLabel" />
      </label>
      <RoomSelector
        selectedRoom={props.box.room}
        updateRoomSelection={room => props.updateBoxConfig(props.x, props.y, { room: room.selector })}
      />
      <small class="form-text text-muted">
        <Text id="dashboard.boxes.voice-assistant.roomHelp" />
      </small>
    </div>
    <p class="text-muted small mb-0">
      <Text id="dashboard.boxes.voice-assistant.configDescription" />
    </p>
  </BaseEditBox>
);

export default connect('httpClient', {})(EditVoiceAssistantBox);
