# ארכיטקטורת סוכני AI (agent architecture) וקוגניציה (cognition)

היחידה הזו מתארת את לולאת הסוכן, את סוגי הסוכנים, ואת התכנון, הזיכרון והחיבורים שלו.

## לולאת הסוכן וסוגי הסוכנים

מודל שפה (LLM) עונה פעם אחת לכל קריאה, וסוכן AI (agent) עוטף אותו בלולאה (loop) של תפיסה, חשיבה, תכנון (planning), פעולה — כולל הרצת כלי — ומשוב שחוזר לשלב הבא. NVIDIA NeMo Agent Toolkit מגדיר שלושה סוגי סוכנים: ReAct Agent חושב מחדש בין קריאות לכלי, Reasoning Agent מתכנן מראש, ו-Tool Calling Agent מפעיל פונקציות ישירות.

## תכנון, זיכרון וחיבורים

תכנון הוא פירוק מטרה לרצף צעדים. זיכרון קצר-טווח (short-term memory) הוא חלון ההקשר הנוכחי, וזיכרון ארוך-טווח (long-term memory) נשמר מחוץ למודל. Model Context Protocol (MCP) מחבר סוכן לכלי בודד, Agent2Agent Protocol (A2A) מחבר בין סוכנים עצמאיים, ו-Retrieval-Augmented Generation (RAG) מוסיף ידע חיצוני מ-vector database.

מתחילים בשיעור הראשון של היחידה.
