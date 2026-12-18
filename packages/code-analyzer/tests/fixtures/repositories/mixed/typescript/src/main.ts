import { User, UserName } from './user.js';

export interface UserFactory {
  create(name: UserName): User;
}

export function createUser(name: UserName): User {
  return new User(name);
}

export const makeNamedUser = (name: UserName) => new User(name);
