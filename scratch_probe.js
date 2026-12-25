const fs = require('fs');
const s = fs.readFileSync('src/components/WalletFundingView.tsx', 'utf8');
const i = s.indexOf('Enter recipient email or User ID');
console.log(JSON.stringify(s.slice(i - 200, i + 900)));
