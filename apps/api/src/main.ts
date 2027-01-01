import { createApp } from './app';
createApp().then(async (app) => {
  await app.listen(Number(process.env.PORT ?? 3000), '0.0.0.0');
  console.log(JSON.stringify({ msg: 'listening', port: process.env.PORT ?? 3000 }));
});
