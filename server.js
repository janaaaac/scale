const http = require('http');
const fs = require('fs');
const path = require('path');
const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');

let port = null;
let parser = null;

let lastReading = 'ST,+00000.00  g';
let isClosedByUser = false;

// SSE clients
const clients = [];

// ==============================
// Broadcast to browser clients
// ==============================
function broadcastMessage(msg) {
  const data = `data: ${JSON.stringify(msg)}\n\n`;

  clients.forEach((res) => {
    res.write(data);
  });
}

// ==============================
// Open COM Port
// ==============================
function openPort() {
  // Prevent duplicate opens
  if (port && (port.isOpen || port.opening)) {
    return;
  }

  SerialPort.list()
    .then((ports) => {
      const hasCOM3 = ports.some(
        (p) => p.path === 'COM3' || p.comName === 'COM3'
      );

      if (!hasCOM3) {
        console.log('COM3 not detected...');
        broadcastMessage({
          type: 'status',
          message: 'Waiting for COM3 device...',
        });

        setTimeout(openPort, 2000);
        return;
      }

      console.log('Trying to open COM3...');

      port = new SerialPort({
        path: 'COM3',
        baudRate: 2400,
        dataBits: 7,
        stopBits: 1,
        parity: 'even',
        autoOpen: false,
      });

      parser = port.pipe(
        new ReadlineParser({
          delimiter: '\n',
        })
      );

      // ==============================
      // DATA EVENT
      // ==============================
      parser.on('data', (line) => {
        const value = line.trim();

        console.log('DATA:', value);

        lastReading = value;

        broadcastMessage({
          type: 'data',
          value,
        });
      });

      // ==============================
      // OPEN EVENT
      // ==============================
      port.on('open', () => {
        console.log('COM3 Opened');

        broadcastMessage({
          type: 'status',
          message: 'COM3 Connected ✓',
        });
      });

      // ==============================
      // ERROR EVENT
      // ==============================
      port.on('error', (err) => {
        console.log('PORT ERROR:', err.message);

        broadcastMessage({
          type: 'error',
          message: err.message,
        });
      });

      // ==============================
      // CLOSE EVENT
      // ==============================
      port.on('close', () => {
        console.log('COM3 Closed');

        broadcastMessage({
          type: 'status',
          message: 'COM3 disconnected...',
        });

        cleanupPort();

        if (!isClosedByUser) {
          setTimeout(openPort, 3000);
        }
      });

      // ==============================
      // OPEN PORT
      // ==============================
      port.open((err) => {
        if (err) {
          console.log('OPEN ERROR:', err.message);

          broadcastMessage({
            type: 'error',
            message: err.message,
          });

          cleanupPort();

          // Windows needs time to release COM port
          setTimeout(openPort, 5000);

          return;
        }
      });
    })
    .catch((err) => {
      console.log('LIST ERROR:', err.message);

      setTimeout(openPort, 3000);
    });
}

// ==============================
// Cleanup Port
// ==============================
function cleanupPort() {
  try {
    if (parser) {
      parser.removeAllListeners();
    }

    if (port) {
      port.removeAllListeners();

      if (port.isOpen) {
        port.close();
      }

      port.destroy();
    }
  } catch (e) {
    console.log('Cleanup Error:', e.message);
  }

  parser = null;
  port = null;
}

// ==============================
// HTTP SERVER
// ==============================
const server = http.createServer((req, res) => {
  // Enable CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST');

  // ==============================
  // Home Page
  // ==============================
  if (req.url === '/' && req.method === 'GET') {
    const htmlPath = path.join(__dirname, 'public', 'index.html');

    fs.readFile(htmlPath, (err, data) => {
      if (err) {
        res.writeHead(404, {
          'Content-Type': 'text/plain',
        });

        res.end('404 - index.html not found');
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'text/html',
      });

      res.end(data);
    });
  }

  // ==============================
  // SSE EVENTS
  // ==============================
  else if (req.url === '/events' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    // Initial status
    res.write(
      `data: ${JSON.stringify({
        type: 'status',
        message: 'Connected to Scale Server',
      })}\n\n`
    );

    // Last reading
    res.write(
      `data: ${JSON.stringify({
        type: 'data',
        value: lastReading,
      })}\n\n`
    );

    clients.push(res);

    req.on('close', () => {
      const index = clients.indexOf(res);

      if (index > -1) {
        clients.splice(index, 1);
      }
    });
  }

  // ==============================
  // 404
  // ==============================
  else {
    res.writeHead(404, {
      'Content-Type': 'text/plain',
    });

    res.end('404 - Not Found');
  }
});

// ==============================
// Start Server
// ==============================
const PORT = 3000;

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
  console.log('Waiting for scale on COM3...');
});

// Delay before opening port
setTimeout(openPort, 1000);

// ==============================
// Graceful Exit
// ==============================
process.on('SIGINT', () => {
  console.log('\nClosing application...');

  isClosedByUser = true;

  cleanupPort();

  process.exit(0);
});