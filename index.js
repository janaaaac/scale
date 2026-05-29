const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');

let port;
let parser;
let retryCount = 0;
const MAX_RETRIES = 99; // Keep retrying indefinitely
const RETRY_DELAY = 500; // 500ms between retries
const INITIAL_DELAY = 1000; // 1 second initial delay on startup
let isClosedByUser = false;

function openPort() {
  try {
    port = new SerialPort({
      path: 'COM3',
      baudRate: 2400,
      dataBits: 7,
      stopBits: 1,
      parity: 'even',
      rtscts: false,
      xon: false,
      xoff: false,
    });

    parser = port.pipe(new ReadlineParser({ delimiter: '\n' }));

    port.on('open', () => {
      console.log('✓ COM3 Opened');
      retryCount = 0;
    });

    parser.on('data', (line) => {
      console.log(line);
    });

    port.on('error', (err) => {
      console.log('ERROR:', err.message);
      
      if (!isClosedByUser && retryCount < MAX_RETRIES) {
        retryCount++;
        const msg = err.message.includes('SetCommState') 
          ? `Hardware Error - Retrying (${retryCount})...` 
          : `Connection Error - Retrying (${retryCount})...`;
        console.log(msg);
        
        if (port) {
          try {
            port.destroy();
          } catch (e) {}
        }
        setTimeout(openPort, RETRY_DELAY);
      }
    });

    port.on('close', () => {
      console.log('⟳ Port closed - waiting for device to reconnect...');
      
      if (!isClosedByUser) {
        if (port) {
          try {
            port.destroy();
          } catch (e) {}
        }
        
        retryCount = 0;
        setTimeout(openPort, 2000); // Wait 2 seconds before retrying
      }
    });
  } catch (err) {
    console.log('ERROR:', err.message);
    
    if (!isClosedByUser && retryCount < MAX_RETRIES) {
      retryCount++;
      setTimeout(openPort, RETRY_DELAY);
    }
  }
}

// Wait before opening port on startup
setTimeout(openPort, INITIAL_DELAY);

// Gracefully close the port on exit
process.on('SIGINT', () => {
  console.log('\nClosing port...');
  isClosedByUser = true;
  
  if (port) {
    if (port.isOpen) {
      port.close(() => {
        port.destroy();
        process.exit(0);
      });
    } else {
      port.destroy();
      process.exit(0);
    }
  } else {
    process.exit(0);
  }
});

console.log('Scale Reader Starting...');
console.log('Unplug and replug cable to reconnect automatically');
console.log('Press Ctrl+C to exit\n');