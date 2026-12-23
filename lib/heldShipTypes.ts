export type HeldShipOther = {
	id: string;
	title: string;
	shippedAt: string;
	hours: number | null;
	status: string;
	makerSlackId: string | null;
};

export type HeldShip = {
	submissionId: string;
	projectId: string | null;
	title: string;
	shippedAt: string;
	makerSlackId: string | null;
	reason: string;
	others: HeldShipOther[];
	paidHours: number | null;
	typedHours: number | null;
	suggestedHours: number | null;
	ownHours: number | null;
	mostHours: number | null;
	approvedHours: number | null;
	lookupNote: string | null;
	canPay: boolean;
};
