const localtunnel = require('C:/Users/fahmi/AppData/Local/npm-cache/_npx/75ac80b86e83d4a2/node_modules/localtunnel');

let currentTunnel = null;

async function connectTunnel() {
  console.log('Connecting to shortscraft tunnel...');
  try {
    currentTunnel = await localtunnel({ port: 8001, subdomain: 'shortscraft' });
    if (currentTunnel.url === 'https://shortscraft.loca.lt') {
      console.log('TUNNEL_ONLINE: https://shortscraft.loca.lt');
      currentTunnel.on('close', () => {
        console.log('Tunnel connection lost. Reconnecting in 3s...');
        setTimeout(connectTunnel, 3000);
      });
      currentTunnel.on('error', (err) => {
        console.log('Tunnel error:', err.message);
        try { currentTunnel.close(); } catch (_) {}
        setTimeout(connectTunnel, 3000);
      });
    } else {
      console.log(`Assigned unexpected url (${currentTunnel.url}). Retrying shortscraft in 4s...`);
      try { currentTunnel.close(); } catch (_) {}
      setTimeout(connectTunnel, 4000);
    }
  } catch (err) {
    console.log('Connect error:', err.message, '- retrying in 4s...');
    setTimeout(connectTunnel, 4000);
  }
}

connectTunnel();

// Keep event loop alive
setInterval(() => {}, 1000 * 60 * 60);
