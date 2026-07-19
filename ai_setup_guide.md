# AI Agent Setup Guide — Step by Step (Hinglish)

Aapka pluggable AI Agent module fully integrate ho chuka hai. Gemini API key ko configure karne aur test karne ke liye ye guide follow karein:

---

## Step 1: Gemini API Key Setup (Fast Method)
Kyunki hamari development machines par direct SQL terminal constraints hain, isliye maine ek special safe automation route banaya hai:

1. Apne local browser mein ye link kholein:
   👉 **[http://localhost:3000/api/ai/seed](http://localhost:3000/api/ai/seed)**
2. Screen par success message aa jayega:
   `"Gemini API Key successfully configured and activated directly in database!"`
3. Ab aapka AI Agent Google Gemini provider ke saath database mein **Active** ho chuka hai!

---

## Step 2: Dashboard Control (Check Settings)
Aap is settings ko manually customize bhi kar sakte hain:

1. WACRM Dashboard kholein: `http://localhost:3000/agents`
2. **Setup** tab par click karein.
3. Wahan aapko ye options milenge:
   - **Provider**: `Google Gemini` select karein.
   - **Model**: `gemini-1.5-flash` likhein.
   - **API Key**: Aapki key automatically save ho chuki hai.
   - **Business context & instructions**: Yahan apne business ke baare mein rules likhein (tone, product list, etc.).
   - **Enable AI assistant**: Master Switch (On rakhein).
   - **Auto-reply to inbound messages**: Bot automated responses (On rakhein).
4. **Advanced Settings**:
   - **Temperature**: `0.7` (Creativity level control).
   - **Confidence Threshold**: `0.6` (Agar AI isse kam confident hai to customer ko human agent ko transfer kar dega).
   - **Retry Count**: `2` (Network issue hone par auto-retry).

---

## Step 3: Test Kaise Karein? (How to Test)

Aap is AI Agent ko do tarike se test kar sakte hain:

### A. Playground Test (Safe Area)
1. Dashboard ke **AI Agents** menu mein **Playground** tab par click karein.
2. Left panel mein **"Test message..."** likhein (jaise: *"Hi, do you have MDF cutouts?"*).
3. Send button click karein. AI Agent knowledge base search karke aapko reply ka preview dikha dega aur response analysis (Intent, Confidence score) right side par dikhayega.

### B. Live WhatsApp Test
1. Apne customer WhatsApp phone se business number par **"Hi"** ya **"Mujhe custom gifts chahiye"** likh kar message bhejien.
2. **Rule check**: Agar flow active nahi hai, ya flow message consume nahi karta, toh AI Agent active reply trigger karein.
3. WhatsApp par AI ka professional response turant customer ko mil jayega!
4. CRM ke **Inbox** aur **Contacts** sections mein customer details save ho jayengi.

---

## Step 4: Special Functions

### 1. Human Escalation (Transfer to Human Agent)
Agar customer bolta hai *"Connect me to a human"* ya abusive language use karta hai, to AI automatic transfer kar deta hai:
- Conversation status **"Pending"** ho jayega.
- AI replying band kar dega.
- Contact notes mein ek **AI Agent Human Escalation Summary** generate ho jayegi taaki aap pure context ke sath conversation handle kar sakein.

### 2. Lead Qualification Summary
Jab customer details batayega (naam, quantity, location), toh AI direct use capture karke contacts panel update karega aur contact profile mein ek **AI Lead Qualification Summary** card insert kar dega.
