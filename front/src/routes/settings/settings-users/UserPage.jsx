import { Text, Localizer } from 'preact-i18n';
import { Link } from 'preact-router/match';
import cx from 'classnames';

import CardFilter from '../../../components/layout/CardFilter';
import UserCard from './UserCard';
import style from './style.css';

const UserPage = ({ children, ...props }) => {
  const { members, isAdmin } = props;
  // nothing to show yet: the list is loading, not empty
  const loaded = props.users !== null;
  const noResult = loaded && members.length === 0;
  const userCount = (props.users || []).length;

  return (
    <div>
      <div class="page-header d-flex flex-column flex-sm-row align-items-start align-items-sm-center justify-content-sm-between">
        <div>
          <h1 class="page-title">
            <Text id="usersSettings.title" />
          </h1>
          <p class={style.pageSubtitle}>
            <Text id="usersSettings.subtitle" />
          </p>
        </div>
        <div class="d-flex align-items-center mt-2 mt-sm-0">
          <div class="d-flex">
            <Localizer>
              <CardFilter
                changeOrderDir={props.changeOrderDir}
                orderValue={props.orderDir}
                search={props.search}
                searchValue={props.searchTerms}
                searchPlaceHolder={<Text id="usersSettings.searchPlaceholder" />}
              />
            </Localizer>
          </div>
          {isAdmin && (
            <Link href="/dashboard/settings/user/new" class="btn btn-outline-primary ml-2 flex-shrink-0">
              <span class="d-none d-lg-inline-block mr-2">
                <Text id="usersSettings.newUserButton" />
              </span>
              <i class="fe fe-plus" />
            </Link>
          )}
        </div>
      </div>

      <div class={cx('dimmer', { active: props.loading })} style={{ minHeight: '12rem' }}>
        <div class="loader" />
        <div class="dimmer-content">
          {noResult && (
            <div class="alert alert-secondary">
              <Text id="usersSettings.noUsersFound" />
            </div>
          )}
          {members.length > 0 && (
            <div class={style.listSummary}>
              <Text
                id={userCount === 1 ? 'usersSettings.oneUserCount' : 'usersSettings.userCount'}
                fields={{ count: userCount }}
              />
            </div>
          )}
          <div class={style.userList}>
            {members.map(user => (
              <UserCard
                key={user.id}
                user={user}
                loggedUser={props.user}
                isAdmin={isAdmin}
                deleteUser={props.deleteUser}
              />
            ))}
          </div>

        </div>
      </div>
    </div>
  );
};

export default UserPage;
