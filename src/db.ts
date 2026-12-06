import { Sequelize } from 'sequelize';

// :memory: creates a fresh SQL database for each server process.
export const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: ':memory:',
  logging: false,
});
