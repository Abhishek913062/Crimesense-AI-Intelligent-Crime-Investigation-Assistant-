# Demo case: Sharma Jewellers burglary

Fictional test data. Clues are designed so the AI can find contradictions, a false alibi and an insider.
**Hidden "answer":** ex-employee Raju Patil broke in; night guard Vikram Rao helped (unplugged camera,
disconnected the alarm battery, used his key, lied about the tea stall and about knowing Raju).

## 1. Create the case (Cases → + New Case)

| Field | Value |
|---|---|
| Title | Sharma Jewellers burglary |
| Crime type | Burglary |
| Priority | High |
| Status | Under Investigation |
| Location | Sharma Jewellers, MG Road, Pune |
| Incident date | 10-10-2026 |

**Description:**
```
Between the night of 10 Oct and early morning of 11 Oct 2026, unknown persons broke the rear window of Sharma Jewellers, MG Road, Pune and stole gold chains, rings and a diamond pendant worth about Rs 4.2 lakh. The burglar alarm did not ring. Theft was discovered by the owner at 8:10 AM on 11 Oct.
```

## 2. Evidence tab – upload these files

| File | Title | Type | Collected at / on |
|---|---|---|---|
| `1_cctv_log.txt` | CCTV footage log | Digital / CCTV | Sharma Jewellers / 11-10-2026 |
| `2_forensic_report.txt` | Forensic scene report | Forensic report | Sharma Jewellers / 11-10-2026 |
| `3_call_records.txt` | Call records of Raju and Vikram | Digital / CCTV | Telecom provider / 12-10-2026 |
| *(optional)* any photo of a broken window | Rear window photo | Photo | Rear window / 11-10-2026 |

For the photo: search "broken window" on https://unsplash.com or https://pexels.com (free), or take one with your phone.

## 3. Statements tab – add these 5 statements

**Suresh Sharma – Victim – 11-10-2026**
```
I am the owner of Sharma Jewellers. I locked the front shutter at about 9 PM on 10 October and went home. Everything was normal. At 8:10 AM on 11 October I opened the shop and saw the rear window broken and display counter 2 empty. Counter 2 was opened with a key, not broken. Only I and our night guard Vikram Rao have that key. The alarm backup battery has had a loose connection for a month; only my staff knew about it. Raju Patil worked for me for three years and left two months ago after an argument about his salary. He said I would regret it. Vikram and Raju were good friends when Raju worked here.
```

**Vikram Rao – Witness (night guard) – 11-10-2026**
```
I am the night guard. I was at the front entrance the whole night except when I went to the tea stall near the signal, from about 1:30 AM to 2:15 AM, because I was feeling sleepy. When I came back at about 2:20 AM I checked the rear lane and saw the broken window, then I called the owner. I did not hear any glass breaking. I do not know Raju Patil well; I have only seen him a few times when he worked here. I have not spoken to him since he left. I have no idea how the camera got unplugged.
```

**Anil Verma – Witness – 11-10-2026**
```
I live on the first floor opposite the rear lane of the jewellery shop. Around 1:45 AM I woke up because I heard glass breaking. From my window I saw a man in a red jacket and black helmet walking quickly from the shop's back side to a white scooter. He was carrying a black bag. I could not see his face because of the helmet, but his walk and height looked like Raju who used to work in that shop. He rode towards Camp. I did not see the guard in the lane at that time.
```

**Raju Patil – Suspect – 12-10-2026**
```
I was at my cousin Mohan's wedding in Nashik on the night of 10 October. I reached at 7 PM and stayed there the whole night until the morning; many relatives saw me. I came back to Pune only on 11 October afternoon by bus. I do not own a red jacket and I do not have a scooter. My phone was with me the whole time. I left the jewellery shop job on my own and I have no anger against Mr. Sharma. I have not been in contact with Vikram since I left.
```

**Mohan Patil – Witness – 12-10-2026**
```
Raju is my cousin. He came to my wedding function in Nashik on 10 October at around 7 PM. He left at about 11 PM, saying he had urgent work in Pune. He took his friend's white scooter that he had borrowed for the trip. The next morning at around 9:40 AM he called me from Pune and asked me to tell anyone who asks that he stayed at the wedding all night.
```

## 4. Run the AI features (in this order)

Your free Gemini model allows about 20 AI requests per day, and this full walkthrough uses about 12.

| Step | Requests | What you should see |
|---|---|---|
| Evidence → *Analyse with AI* on the forensic report | 1 | Key used on counter, alarm battery, fingerprint match |
| Statements → *Analyse with AI* on Vikram Rao | 1 | Red flags: tea stall claim, "don't know Raju" |
| Contradictions → *Run detection* | 1 | Raju vs Mohan, Vikram vs CCTV, Vikram vs call records |
| Timeline & Alibis → *Run reconstruction* | 1 | Raju's and Vikram's alibis **contradicted** |
| Relationship Graph → *Build graph* | 1 | Raju ↔ Vikram link, white scooter, shop |
| AI Recommendations → *Run AI team* | 4 | Arrest/interrogate, DNA, trace scooter, recover jewellery |
| Report → *Run report* | 1 | Full report with tables |
| Legal Search → AI answer | 1 each | e.g. "Which sections apply to burglary with help of an insider?" |
