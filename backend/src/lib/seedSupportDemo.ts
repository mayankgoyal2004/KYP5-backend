import prisma from "./prisma.js";

async function seedSupportDemo() {
  try {
    const institutions = await prisma.institution.findMany({ take: 5 });
    if (institutions.length === 0) {
      console.log("No institutions found to seed support tickets.");
      return;
    }

    const existingTickets = await prisma.supportTicket.count();
    if (existingTickets > 0) {
      console.log(`Support tickets already exist (${existingTickets} tickets).`);
      return;
    }

    console.log("Seeding demo support tickets matching UI specification...");

    // 1. Institution 1 ticket
    const inst1 = institutions[0];
    const ticket1 = await prisma.supportTicket.create({
      data: {
        institutionId: inst1.id,
        subject: "Priority Live Support",
        status: "OPEN",
        priority: "MEDIUM",
        lastMessageAt: new Date(),
        lastMessageText: "Hello! We are looking into this right away...",
        unreadSuperAdmin: 0,
        unreadInstitution: 0,
        messages: {
          create: [
            {
              senderType: "SYSTEM",
              senderName: "Priority Desk Bot",
              message: `Welcome to Priority Live Support! Our technical and operations team is here to assist ${inst1.name}. Please describe your query, request, or issue.`,
              isRead: true,
            },
            {
              senderType: "INSTITUTE_ADMIN",
              senderName: "Institute Coordinator",
              message: "Hello team, we are setting up our first Class 10 psychometric exam. Can you verify our unlisted link?",
              isRead: true,
            },
            {
              senderType: "SUPER_ADMIN",
              senderName: "Platform Super Admin",
              message: "Hello! We are looking into this right away... Your test access link and anti-cheat passcode have been verified active.",
              isRead: true,
            },
          ],
        },
      },
    });

    // 2. Institution 2 ticket (if exists)
    if (institutions.length > 1) {
      const inst2 = institutions[1];
      await prisma.supportTicket.create({
        data: {
          institutionId: inst2.id,
          subject: "Student Quota Top-Up Inquiry",
          status: "OPEN",
          priority: "HIGH",
          lastMessageAt: new Date(Date.now() - 3600000 * 2),
          lastMessageText: "Can we add 250 additional student seats for next week's session?",
          unreadSuperAdmin: 1,
          unreadInstitution: 0,
          messages: {
            create: [
              {
                senderType: "SYSTEM",
                senderName: "Priority Desk Bot",
                message: `Welcome to Priority Live Support! Our technical and operations team is here to assist ${inst2.name}. Please describe your query, request, or issue.`,
                isRead: true,
              },
              {
                senderType: "INSTITUTE_ADMIN",
                senderName: "Principal Office",
                message: "Can we add 250 additional student seats for next week's session?",
                isRead: false,
              },
            ],
          },
        },
      });
    }

    console.log("Support demo data seeded successfully!");
  } catch (error) {
    console.error("Error seeding support demo data:", error);
  }
}

seedSupportDemo().then(() => process.exit(0));
