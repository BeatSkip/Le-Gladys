import { Component } from 'preact';
import { connect } from 'unistore/preact';
import get from 'get-value';

import { USER_ROLE } from '../../../../../server/utils/constants';
import SettingsLayout from '../SettingsLayout';
import UserPage from './UserPage';

const fullName = user => `${user.firstname || ''} ${user.lastname || ''}`.trim();

const matchesSearch = (search, user) => {
  const needle = (search || '').trim().toLowerCase();
  if (!needle) {
    return true;
  }
  return [fullName(user), user.email].some(value => typeof value === 'string' && value.toLowerCase().includes(needle));
};

class SettingsUsers extends Component {
  state = {
    users: null,
    loading: true,
    orderDir: 'asc',
    searchTerms: ''
  };

  isAdmin = () => get(this.props, 'user.role') === USER_ROLE.ADMIN;

  getUsers = async () => {
    try {
      const users = await this.props.httpClient.get('/api/v1/user', {
        fields: 'id,firstname,lastname,selector,role,picture,email',
        order_dir: 'asc'
      });
      this.setState({ users, loading: false });
    } catch (e) {
      console.error(e);
      this.setState({ loading: false });
    }
  };

  search = e => {
    this.setState({ searchTerms: e.target.value });
  };

  changeOrderDir = e => {
    this.setState({ orderDir: e.target.value });
  };

  deleteUser = async (user, callback) => {
    try {
      await this.props.httpClient.delete(`/api/v1/user/${user.selector}`);
      this.setState({ users: this.state.users.filter(existing => existing.id !== user.id) });
    } catch (e) {
      console.error(e);
      callback(e);
    }
  };

  componentDidMount() {
    this.getUsers();
  }

  render(props, state) {
    const direction = state.orderDir === 'desc' ? -1 : 1;
    const members = (state.users || [])
      .filter(user => matchesSearch(state.searchTerms, user))
      .sort((a, b) => direction * fullName(a).localeCompare(fullName(b), undefined, { sensitivity: 'base' }));
    return (
      <SettingsLayout>
        <UserPage
          {...props}
          {...state}
          members={members}
          isAdmin={this.isAdmin()}
          search={this.search}
          changeOrderDir={this.changeOrderDir}
          deleteUser={this.deleteUser}
        />
      </SettingsLayout>
    );
  }
}

export default connect('user,httpClient', {})(SettingsUsers);
